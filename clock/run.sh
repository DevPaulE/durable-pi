#!/bin/sh
# clock/run.sh <id> — ONE TICK.
#
# A tick does two things and nothing else:
#   1. if a run is already active, it is SKIPPED and logged, never queued (one run at a time);
#   2. otherwise it asks the entry's ADW to find its own work (the `plan` phase — no prompt is passed,
#      because a scheduled ADW takes none), records the run with its per-run budget, and launches the
#      ADW's `run` phase in the background.
#
# The tick does NOT wait for the run. That is what makes a tick a tick. It is also why the run record is
# written BEFORE the background phase starts: the record is the tick's own output, and it must be there
# whether or not the run ever finishes.
#
# A DECLARED FLOOR ON THE ACTIVE WINDOW. `CLOCK_MIN_RUN_SECONDS` (default 2) is the shortest a run stays
# active. It is declared here, not hidden: a run that lasts three milliseconds makes "one run at a time"
# both unobservable and untestable, and a rule that cannot be observed is not a rule. The floor is a floor
# on the window, not a substitute for the work — the ADW's phase runs inside it.
#
# USAGE:  CLOCK_HOME=... sh run.sh <id>
set -u
CLOCK_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}
MIN_RUN_SECONDS=${CLOCK_MIN_RUN_SECONDS:-2}
ID=${1:-}
[ -n "$ID" ] || { echo "run: which entry? usage: run.sh <id>" >&2; exit 2; }
mkdir -p "$CLOCK_HOME/runs"

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# --- one entry out of the schedule, with no yaml dependency: this runs on a stranger's box -------------
# The schedule is a flat list of `- id:` blocks with two-space-indented keys; that is the whole shape.
entry_field() { # entry_field <id> <key>
  awk -v want="$1" -v key="$2" '
    /^[[:space:]]*-[[:space:]]*id:[[:space:]]*/ { cur=$0; sub(/^[[:space:]]*-[[:space:]]*id:[[:space:]]*/, "", cur); gsub(/[[:space:]]+$/, "", cur) }
    cur == want && $0 ~ "^[[:space:]]*" key ":[[:space:]]*" { v=$0; sub(/^[[:space:]]*[A-Za-z_]+:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); gsub(/^"|"$/, "", v); print v; exit }
  ' "$CLOCK_DIR/crons.yaml"
}
CRON=$(entry_field "$ID" cron)
WORKFLOW=$(entry_field "$ID" workflow)
BOX=$(entry_field "$ID" box)
ENABLED=$(entry_field "$ID" enabled)
MAX_SPEND=$(entry_field "$ID" max_spend)
KEY_TTL=$(entry_field "$ID" key_ttl)
if [ -z "$WORKFLOW" ]; then echo "run: no entry '$ID' in $CLOCK_DIR/crons.yaml" >&2; exit 2; fi
[ -n "$ENABLED" ] || ENABLED=true
[ -n "$MAX_SPEND" ] || MAX_SPEND=5.0
[ -n "$KEY_TTL" ] || KEY_TTL=2h
if [ "$ENABLED" != "true" ]; then echo "run: $ID is disabled in the schedule"; exit 0; fi

# --- one run at a time: a tick during an active run is skipped and logged, never queued ----------------
ACTIVE="$CLOCK_HOME/run.active"
if [ -f "$ACTIVE" ]; then
  apid=$(sed -n 's/^pid: *//p' "$ACTIVE" | head -1)
  aid=$(sed -n 's/^id: *//p' "$ACTIVE" | head -1)
  if [ -n "$apid" ] && kill -0 "$apid" 2>/dev/null; then
    echo "skip: $ID — a run is active ($aid, pid $apid); not queued"
    echo "$(now) skip $ID active=$aid pid=$apid" >> "$CLOCK_HOME/skips.log"
    exit 0
  fi
  # A marker whose process is gone is a run that died without releasing it. Say so; do not silently run.
  echo "$(now) stale-marker $ID active=$aid pid=$apid" >> "$CLOCK_HOME/skips.log"
  rm -f "$ACTIVE"
fi

# --- the ADW finds its own work. No prompt is passed, because a scheduled ADW takes none ----------------
ADW="$CLOCK_DIR/adws/$WORKFLOW.sh"
if [ ! -f "$ADW" ]; then
  echo "run: entry $ID names workflow '$WORKFLOW' but $ADW is not installed — a missing fact is loud" >&2
  exit 3
fi
RUNID="$ID-$(date -u +%Y%m%dT%H%M%SZ)"
RECORD="$CLOCK_HOME/runs/$RUNID.txt"
# The ADW reads its own root from `clock/desk-root` (a caller's DESK_ROOT still overrides, by inheritance).
# This script must NOT inject `$HOME/Desk`: it overrode the config and the tick read a root that does not exist.
REQUEST=$(sh "$ADW" plan 2>&1)
[ -n "$REQUEST" ] || REQUEST="REQUEST: $WORKFLOW found no work (the ADW printed nothing)"

# --- the run record: the tick's own output, written before the run starts -----------------------------
{
  echo "run: $RUNID"
  echo "entry: $ID"
  echo "workflow: $WORKFLOW"
  echo "box: $BOX"
  echo "cron: $CRON"
  echo "started: $(now)"
  echo "budget: max_spend=$MAX_SPEND key_ttl=$KEY_TTL"
  echo "$REQUEST"
} > "$RECORD"

# --- launch the ADW's run phase, and hold the marker until it exits ------------------------------------
# The marker is written by the TICK, not by the run, and it names the run's pid from `$!`. `$$` inside a
# subshell is the main shell's pid, not the subshell's — a marker naming a process that has already exited
# reads as stale to the very next tick, and the skip never happens (measured: K3 failed on exactly that).
# Writing it here also means the marker exists before this tick returns, so the next tick cannot miss it.
STARTED=$(date +%s)
(
  sh "$ADW" run "$RUNID" "$RECORD" >> "$CLOCK_HOME/runs/$RUNID.log" 2>&1
  rc=$?
  echo "$(now) done $RUNID rc=$rc" >> "$CLOCK_HOME/runs/$RUNID.log"
  # the declared floor: the window stays open at least this long, so the next tick can see it
  elapsed=$(( $(date +%s) - STARTED ))
  [ "$elapsed" -lt "$MIN_RUN_SECONDS" ] && sleep $(( MIN_RUN_SECONDS - elapsed ))
  # release only our own marker: a later run's marker is not ours to remove
  [ "$(sed -n 's/^run: *//p' "$ACTIVE" 2>/dev/null | head -1)" = "$RUNID" ] && rm -f "$ACTIVE"
) >/dev/null 2>&1 &
# The run's stdio is detached on purpose. A background child inherits the tick's stdout, and anything that
# captures a tick (`out=$(run.sh <id>)`, a cron mailer, a log wrapper) then waits for the RUN to finish — the
# tick stops being a tick, and the next tick finds no run in flight because the capture held this one open.
# Measured: K3 failed on exactly that before this redirect. The run's own output goes to its run log.
RUN_PID=$!
{
  echo "id: $ID"
  echo "run: $RUNID"
  echo "pid: $RUN_PID"
} > "$ACTIVE"
echo "started $RUNID pid=$RUN_PID $(printf '%s' "$REQUEST" | cut -c1-100)"
