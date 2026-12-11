#!/bin/sh
# adw-round-cycle — the workflow that STARTS a round.
#
# It scaffolds `orchestrator/<id>/` from `templates/WO/`, fills the round's WO from the queue's `task`, and
# moves the queue entry off `queued`. Then it stops.
#
# WHAT IT DOES NOT DO, and this is the point of the round: it does not rule on anything. It does not approve
# a row set, does not push, does not send, does not spend. The state it writes is `building` — the round has
# been STARTED. Everything after that (the build, the cross-check, the ruling, the push) is a person's or a
# later round's, and the queue entry stays where it is until someone moves it.
#
# A round that already has a directory is NOT overwritten. `cp -R` over a round that exists would replace
# its gate with the template's — which would quietly rewrite the very thing that is measuring the round. A
# non-empty round dir is a loud fault instead.
#
#   in:  $REQUEST — "REQUEST: adw-round-cycle — round <id>: <task>"
#   out: one line beginning `receipt:` — what changed.
set -u
RUNID=${1:-unknown}
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}
REQUEST=${REQUEST:-}
WORKER_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
SRC=$(CDPATH= cd -- "$WORKER_DIR/.." && pwd)
# Where the queue is and where the template is are defaulted to the repo. The scaffold ROOT is NOT: it
# comes from `clock/rounds-root`, one named place, whose shipped value is the work repo. A default inside
# this script is exactly what went wrong in round 37 — it pointed at the desk repo, and a round landed where
# its gate is not.
QUEUE=${ROUNDS_FILE:-$SRC/rounds.yaml}
TEMPLATE=${ROUND_TEMPLATE:-$SRC/templates/WO}
rounds_root() {
  if [ -n "${ROUNDS_ROOT:-}" ]; then printf '%s' "$ROUNDS_ROOT"; return; fi
  awk '!/^[[:space:]]*#/ && NF { print; exit }' "$SRC/clock/rounds-root" 2>/dev/null
}
ROOT=$(rounds_root)
[ -n "$ROOT" ] || {
  echo "adw-round-cycle: fault: no scaffold root — $SRC/clock/rounds-root is missing and ROUNDS_ROOT is unset." >&2
  echo "adw-round-cycle: fault: refusing to guess one; a round must not be scaffolded into the desk repo." >&2
  exit 3
}

q_field() {
  awk -v want="$1" -v key="$2" '
    /^[[:space:]]*-[[:space:]]*id:[[:space:]]*/ { cur=$0; sub(/^[[:space:]]*-[[:space:]]*id:[[:space:]]*/, "", cur); gsub(/[[:space:]]+$/, "", cur) }
    cur == want && $0 ~ "^[[:space:]]*" key ":[[:space:]]*" { v=$0; sub(/^[[:space:]]*[A-Za-z_]+:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); gsub(/^"|"$/, "", v); print v; exit }
  ' "$QUEUE"
}

# The round is the one the REQUEST names; a REQUEST that names none falls back to the first queued one.
ID=$(printf '%s' "$REQUEST" | sed -n 's/.*round \([a-z0-9-]*\):.*/\1/p')
[ -n "$ID" ] || ID=$(for i in $(sed -n 's/^[[:space:]]*-[[:space:]]*id:[[:space:]]*//p' "$QUEUE" | sed 's/[[:space:]]*$//'); do [ "$(q_field "$i" state)" = "queued" ] && { printf '%s' "$i"; break; }; done)
[ -n "$ID" ] || { echo "adw-round-cycle: fault: the REQUEST names no round and the queue has no queued one" >&2; exit 3; }
TASK=$(q_field "$ID" task)
STATE=$(q_field "$ID" state)
[ -n "$TASK" ] || { echo "adw-round-cycle: fault: no round '$ID' in $QUEUE" >&2; exit 3; }
[ "$STATE" = "queued" ] || { echo "adw-round-cycle: fault: round $ID is '$STATE', not 'queued' — the queue starts queued rounds only" >&2; exit 3; }

RD="$ROOT/$ID"
if [ -d "$RD" ] && [ -n "$(ls -A "$RD" 2>/dev/null)" ]; then
  echo "adw-round-cycle: fault: $RD already exists — a round is never scaffolded over (its gate would be replaced by the template's)" >&2
  exit 3
fi
[ -d "$TEMPLATE" ] || { echo "adw-round-cycle: fault: no template at $TEMPLATE" >&2; exit 3; }

# --- scaffold ------------------------------------------------------------------------------------------
mkdir -p "$RD"
cp -R "$TEMPLATE/." "$RD/"

# Fill the WO from the queue's task. An exact-substring replacement, never a regex: a task containing `/`,
# `&` or `.` must land in the file as it is written in the queue.
fill() { # fill <file> <placeholder> <value>
  awk -v ph="$2" -v val="$3" '
    { i = index($0, ph)
      if (i > 0) { print substr($0, 1, i - 1) val substr($0, i + length(ph)) } else print }
  ' "$1" > "$1.tmp" && mv "$1.tmp" "$1"
}
fill "$RD/WO.md" '<title>' "$TASK"
fill "$RD/WO.md" '<what changes, in one line>' "$TASK"
fill "$RD/WO.md" '<N>' "$ID"
fill "$RD/WO.md" '<seat>' "pi seat (Aria)"
fill "$RD/WO.md" '<date>' "$(date -u +%Y-%m-%d)"
fill "$RD/WO.md" '<repo>' "durable-pi"
fill "$RD/WO.md" '<commit>' "$(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo unknown)"

# --- the state moves off queued, and stops there ---------------------------------------------------------
if ! grep -qF "$TASK" "$RD/WO.md"; then
  echo "adw-round-cycle: fault: the scaffolded WO does not carry the task — refusing to move the state" >&2
  exit 3
fi
awk -v want="$ID" '
  /^[[:space:]]*-[[:space:]]*id:[[:space:]]*/ { cur=$0; sub(/^[[:space:]]*-[[:space:]]*id:[[:space:]]*/, "", cur); gsub(/[[:space:]]+$/, "", cur) }
  cur == want && $0 ~ "^[[:space:]]*state:[[:space:]]*" { sub(/state:[[:space:]]*[a-z-]+/, "state: building") }
  { print }
' "$QUEUE" > "$QUEUE.tmp" && mv "$QUEUE.tmp" "$QUEUE"

echo "adw-round-cycle: scaffolded $RD from $TEMPLATE (root: $ROOT)"
echo "receipt: started round $ID — scaffolded $RD from templates/WO and moved its state from queued to building"
echo "adw-round-cycle: the round is started, not ruled on: no row set was approved, nothing was pushed, nothing was sent"
