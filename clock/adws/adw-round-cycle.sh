#!/bin/sh
# adw-round-cycle — the ADW that starts a round. The rounds start on the clock, not on Paul's prompt.
#
#   plan        take the FIRST round whose state is `queued` and print the run's REQUEST. No prompt is
#               passed in: a scheduled ADW finds its own work, and the queue IS the work.
#   run <id> <record>   start it — scaffold the round from templates/WO/, fill its WO from the queue's
#               `task`, and move the state off `queued`. The work itself is the `adw-round-cycle` workflow,
#               so the worker records the outcome like any other run.
#
# THE QUEUE STARTS ROUNDS; IT DOES NOT RULE ON THEM. This ADW moves a round from `queued` to `building` and
# stops there. It never approves a ruling, never pushes, never sends, never spends. A round whose state is
# `needs-human` is never picked up again — `plan` only ever takes `queued`, and that is the whole guard.
#
# Source: dpi-work/AUTOMATION-round-cycle-2026-12-10.md.
set -u
ADW_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CLOCK_DIR=$(CDPATH= cd -- "$ADW_DIR/.." && pwd)
SRC=$(CDPATH= cd -- "$CLOCK_DIR/.." && pwd)
QUEUE=${ROUNDS_FILE:-$SRC/rounds.yaml}

# --- where a round is scaffolded (round 38) -------------------------------------------------------------
# ONE named place: `clock/rounds-root`, whose shipped value is the WORK repo, where the rounds live.
# `ROUNDS_ROOT` overrides it. There is no default inside this script, because the default that used to be
# here pointed at the desk repo and scaffolded rounds where their gates are not.
rounds_root() {
  if [ -n "${ROUNDS_ROOT:-}" ]; then printf '%s' "$ROUNDS_ROOT"; return; fi
  awk '!/^[[:space:]]*#/ && NF { print; exit }' "$CLOCK_DIR/rounds-root" 2>/dev/null
}

# --- the queue, read with no yaml dependency: a flat list of `- id:` blocks with two-space-indented keys --
q_field() { # q_field <id> <key>
  awk -v want="$1" -v key="$2" '
    /^[[:space:]]*-[[:space:]]*id:[[:space:]]*/ { cur=$0; sub(/^[[:space:]]*-[[:space:]]*id:[[:space:]]*/, "", cur); gsub(/[[:space:]]+$/, "", cur) }
    cur == want && $0 ~ "^[[:space:]]*" key ":[[:space:]]*" { v=$0; sub(/^[[:space:]]*[A-Za-z_]+:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); gsub(/^"|"$/, "", v); print v; exit }
  ' "$QUEUE"
}
q_ids() { sed -n 's/^[[:space:]]*-[[:space:]]*id:[[:space:]]*//p' "$QUEUE" | sed 's/[[:space:]]*$//'; }
first_queued() {
  for id in $(q_ids); do
    [ "$(q_field "$id" state)" = "queued" ] && { printf '%s' "$id"; return; }
  done
}

PHASE=${1:-plan}
case "$PHASE" in
  plan)
    [ -f "$QUEUE" ] || { echo "REQUEST: adw-round-cycle — no queue at $QUEUE; nothing to start"; exit 0; }
    ID=$(first_queued)
    ROOT=$(rounds_root)
    if [ -z "$ROOT" ]; then
      echo "REQUEST: adw-round-cycle — no scaffold root: clock/rounds-root is missing and ROUNDS_ROOT is unset"
    elif [ -z "$ID" ]; then
      echo "REQUEST: adw-round-cycle — no queued round in $QUEUE; nothing to start (scaffold root: $ROOT)"
    else
      echo "REQUEST: adw-round-cycle — round $ID: $(q_field "$ID" task) [scaffold root: $ROOT]"
    fi
    ;;
  run)
    RUNID=${2:-}; RECORD=${3:-}
    [ -n "$RUNID" ] || { echo "adw-round-cycle: which run? usage: adw-round-cycle.sh run <run-id> [record]" >&2; exit 2; }
    # The record is the run's own. When the clock made it, it is there; when this ADW is driven directly
    # (a gate, a person), it is made here from the queue, so the run still has a record to route on.
    if [ -n "$RECORD" ] && [ ! -f "$RECORD" ]; then
      ID=$(first_queued)
      [ -n "$ID" ] || { echo "adw-round-cycle: fault: no queued round in $QUEUE" >&2; exit 3; }
      mkdir -p "$(dirname -- "$RECORD")"
      {
        echo "run: $RUNID"
        echo "entry: adw-round-cycle"
        echo "workflow: adw-round-cycle"
        echo "box: desk"
        echo "started: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
        echo "scaffold_root: $(rounds_root)"
        echo "REQUEST: adw-round-cycle — round $ID: $(q_field "$ID" task) [scaffold root: $(rounds_root)]"
      } > "$RECORD"
    fi
    # The root is checked HERE, before the work is handed on: a run with no scaffold root must not be
    # started at all. Handing a root-less REQUEST to the worker would only move the fault one step away
    # from the thing that caused it. The workflow checks it too, because a workflow can be driven directly.
    ROOT=$(rounds_root)
    if [ -z "$ROOT" ]; then
      echo "adw-round-cycle: fault: no scaffold root — $CLOCK_DIR/rounds-root is missing and ROUNDS_ROOT is unset." >&2
      echo "adw-round-cycle: fault: refusing to guess one; a round must not be scaffolded into the desk repo." >&2
      exit 3
    fi
    WORKER="$SRC/worker/run.sh"
    if [ ! -f "$WORKER" ]; then
      echo "adw-round-cycle: fault: no worker at $WORKER — the round cannot be started" >&2
      exit 3
    fi
    exec sh "$WORKER" "$RUNID" "$RECORD"
    ;;
  *) echo "adw-round-cycle: unknown phase '$PHASE'" >&2; exit 2;;
esac
