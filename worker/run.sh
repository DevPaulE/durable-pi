#!/bin/sh
# worker/run.sh <run-id> [record] — THE WORKER: it takes a REQUEST and runs the work it names.
#
# The clock records a REQUEST and launches the entry's ADW. The ADW hands the run here. The worker:
#   1. reads the run's REQUEST out of the run record the clock wrote;
#   2. routes it to the workflow it names (worker/workflows/<workflow>.sh);
#   3. runs that workflow's work;
#   4. records the OUTCOME against the run id, carrying a receipt: what changed, not "done".
#
# A REQUEST whose workflow does not exist is a loud fault naming it. Nothing is guessed and nothing falls
# back to a default workflow: a REQUEST that names no work the worker can do is a fact the person needs,
# and a worker that silently does nothing is the failure this whole primitive exists to prevent.
#
# THE WORKER RUNS WORK. It does not send, pay, or write outside the desk. Every effect it has is a file
# under $CLOCK_HOME (its own home) or, where a workflow says so, under the desk root. No network, no key,
# no outbound call: those need Paul's word, and there is no code path here for them.
#
# USAGE:  CLOCK_HOME=... sh worker/run.sh <run-id>
set -u
WORKER_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}
RUNID=${1:-}
[ -n "$RUNID" ] || { echo "worker: which run? usage: worker/run.sh <run-id>" >&2; exit 2; }
# The fault NAMES what is missing, both of them. A run with no record and a record with no workflow are
# different faults and they say different things; neither falls back to a default.
RECORD=${2:-$CLOCK_HOME/runs/$RUNID.txt}
[ -f "$RECORD" ] || { echo "worker: fault: the run record is missing at $RECORD — nothing to route" >&2; exit 3; }

field() { sed -n "s/^$1: *//p" "$RECORD" | head -1; }
WORKFLOW=$(field workflow)
REQUEST=$(sed -n 's/^REQUEST: *//p' "$RECORD" | head -1)
[ -n "$WORKFLOW" ] || { echo "worker: fault: the run record at $RECORD names no workflow" >&2; exit 3; }

# The REQUEST names its own workflow in its first token. When it disagrees with the record, say so and stop:
# two answers to "which workflow" is a fault, not a choice to make silently.
NAMED=$(printf '%s' "$REQUEST" | awk '{print $1}')
if [ -n "$NAMED" ] && [ "$NAMED" != "$WORKFLOW" ] && [ "$NAMED" != "no" ] && [ "$NAMED" != "nothing" ]; then
  echo "worker: fault: the run record names workflow '$WORKFLOW' but its REQUEST names '$NAMED'" >&2
  exit 3
fi

MODULE="$WORKER_DIR/workflows/$WORKFLOW.sh"
if [ ! -f "$MODULE" ]; then
  echo "worker: fault: no workflow named '$WORKFLOW' — looked for $MODULE" >&2
  exit 3
fi

# `runs/` is created here, not assumed. The clock makes it on a real tick, so this only bites a direct call
# (a gate, a person) — and it bit: the outcome redirect failed, and the worker said it had written the file.
# A claim without a receipt, made by the desk's own worker, is the exact thing this desk refuses to ship.
mkdir -p "$CLOCK_HOME/runs" "$CLOCK_HOME/work"
OUT=$(CLOCK_HOME="$CLOCK_HOME" RUN_ID="$RUNID" RECORD="$RECORD" REQUEST="$REQUEST" sh "$MODULE" "$RUNID" "$RECORD" 2>&1)
RC=$?
RECEIPT=$(printf '%s' "$OUT" | grep -m1 '^receipt:' || true)

# The outcome is bound to the run id, and it lives beside the run record. It is NOT named .txt: the clock's
# own record is the newest .txt in runs/, and a second .txt would be picked up as "the run" by anything that
# reads the newest one.
OUTFILE="$CLOCK_HOME/runs/$RUNID.outcome"
{
  echo "outcome: $RUNID"
  echo "entry: $(field entry)"
  echo "workflow: $WORKFLOW"
  echo "finished: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "worker_rc: $RC"
  if [ -n "$RECEIPT" ]; then
    echo "$RECEIPT"
  else
    echo "receipt: nothing changed — the workflow '$WORKFLOW' returned no receipt (rc=$RC)"
  fi
} > "$OUTFILE"

# Say it only if it is true. The file is read back before the worker claims it wrote one.
if [ ! -s "$OUTFILE" ]; then
  printf '%s\n' "$OUT"
  echo "worker: fault: the outcome for $RUNID could not be written to $OUTFILE — nothing was recorded" >&2
  exit 3
fi

printf '%s\n' "$OUT"
echo "outcome: $RUNID written to $OUTFILE"
[ "$RC" -eq 0 ] || { echo "worker: fault: workflow '$WORKFLOW' failed (rc=$RC); the outcome says so" >&2; exit "$RC"; }
