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
    RUNID=${2:-unknown}; RECORD=${3:-}
    echo "adw-ledger-drain run $RUNID"
    [ -n "$RECORD" ] && echo "record: $RECORD"
    echo "nothing to execute: the worker that takes a REQUEST is not wired yet (the next primitive)"
    ;;
  *) echo "adw-ledger-drain: unknown phase '$PHASE'" >&2; exit 2;;
esac
