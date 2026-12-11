#!/bin/sh
# adw-ledger-drain — the workflow the drain REQUEST routes to: take the oldest unclosed item and make it
# a work order.
#
# This is the desk's own work, done without a person in the loop. What it may do is bounded on purpose:
# it READS the record, and it WRITES one artefact under the clock's own home. It does not write a ledger
# line, does not send anything, and does not spend: a scheduled job that appends to an append-only record
# on its own is a decision for Paul, not a step in a primitive.
#
#   in:  $REQUEST — the line the clock's ADW found, e.g.
#        "REQUEST: adw-ledger-drain — oldest unclosed item in garden-shed, dated 2026-02-26: Order the new pad formwork."
#   out: one line beginning `receipt:` — what changed.
set -u
RUNID=${1:-unknown}
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}
REQUEST=${REQUEST:-}

work_dir="$CLOCK_HOME/work"
order="$work_dir/$RUNID.md"
mkdir -p "$work_dir"

# The REQUEST is "<workflow> — <what it found>". Nothing found is a run with no work, and it says so.
found=$(printf '%s' "$REQUEST" | sed 's/^[^—]*—[[:space:]]*//')
case "$REQUEST" in
  *"no unclosed item"*|"")
    echo "adw-ledger-drain: $found"
    echo "receipt: drained nothing — $found"
    exit 0
    ;;
esac

slug=$(printf '%s' "$found" | sed -n 's/.*in \([a-z0-9-]*\),.*/\1/p')
date=$(printf '%s' "$found" | sed -n 's/.*dated \([0-9-]*\).*/\1/p')
text=$(printf '%s' "$found" | sed -n 's/.*: \(.*\)$/\1/p')

{
  echo "# Work order — $RUNID"
  echo
  echo "Claimed by the clock, not by a person. The REQUEST was found by the desk's own drain."
  echo
  echo "- project: $slug"
  echo "- line dated: $date"
  echo "- the item: $text"
  echo "- source of the REQUEST: $REQUEST"
  echo
  echo "## What the worker did"
  echo
  echo "Claimed the item and wrote this work order. It did **not** write a ledger line, send anything, or"
  echo "spend anything: a scheduled job that appends to an append-only record is Paul's decision, not this"
  echo "primitive's. The next workflow that consumes a work order is what closes this item."
} > "$order"

echo "adw-ledger-drain: claimed $slug ($date)"
echo "receipt: wrote work/$RUNID.md — claimed $slug, line dated $date: $text"
