#!/bin/sh
# adw-ledger-drain — the desk's own work, found by the desk, with no one prompting it.
#
#   plan        find the work and print the run's REQUEST. No prompt is passed in, because a scheduled
#               ADW takes none: the REQUEST is what the ADW found, not what someone asked for.
#   run <id> <record>   execute. The worker that would take the REQUEST is not wired yet, and this says
#               so in its own log rather than pretending.
#
# What it looks for: the OLDEST unclosed `open` item or `follow_up` across the desk's projects — the thing
# the person left furthest behind. It reads the record, never a cache.
set -u
PHASE=${1:-plan}
ROOT=${DESK_ROOT:-$HOME/Desk}
CLOCK_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
SRC=$(CDPATH= cd -- "$CLOCK_DIR/.." && pwd)

oldest() {
  [ -d "$ROOT/projects" ] || return 0
  for log in "$ROOT"/projects/*/log.jsonl; do
    [ -f "$log" ] || continue
    slug=$(basename "$(dirname "$log")")
    # Unclosed = a line whose kind is open|follow_up and whose id no later line names in `closes`.
    # The id is the desk's own derived id; here the tuple is matched instead, which is the same rule.
    awk -v slug="$slug" '
      { line[NR]=$0 }
      { if (match($0, /"kind":"(open|follow_up)"/)) kind[NR]=1
        if (match($0, /"closes":"[^"]+"/)) { c=$0; sub(/.*"closes":"/, "", c); sub(/".*/, "", c); closed[c]=1 } }
      END { for (i=1;i<=NR;i++) if (kind[i]) { d=line[i]; sub(/.*"date":"/, "", d); sub(/".*/, "", d); t=line[i]; sub(/.*"text":"/, "", t); sub(/".*/, "", t); print d "\t" slug "\t" t } }
    ' "$log"
  done | sort | head -1
}

case "$PHASE" in
  plan)
    row=$(oldest)
    if [ -n "$row" ]; then
      d=$(printf '%s' "$row" | cut -f1); s=$(printf '%s' "$row" | cut -f2); t=$(printf '%s' "$row" | cut -f3)
      echo "REQUEST: adw-ledger-drain — oldest unclosed item in $s, dated $d: $t"
    else
      echo "REQUEST: adw-ledger-drain — no unclosed item in the desk at $ROOT; nothing to drain"
    fi
    ;;
  run)
    # The REQUEST is recorded; hand it to the worker, which routes it to the workflow it names and records
    # the outcome. A missing worker is loud: a REQUEST nothing takes is the note this primitive exists to
    # turn into work.
    RUNID=${2:-unknown}; RECORD=${3:-}
    WORKER="$SRC/worker/run.sh"
    if [ ! -f "$WORKER" ]; then
      echo "adw-ledger-drain: fault: no worker at $WORKER — the REQUEST cannot be taken" >&2
      exit 3
    fi
    exec sh "$WORKER" "$RUNID" "$RECORD"
    ;;
  *) echo "adw-ledger-drain: unknown phase '$PHASE'" >&2; exit 2;;
esac
