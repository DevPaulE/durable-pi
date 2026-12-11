#!/bin/sh
# review/run.sh <run-id> — THE REVIEW.
#
# When the worker lands an outcome, the review runs the CODE GATES on it and a REVIEWER against the desk's
# taste, and returns a verdict PER CRITERION: `ship`, or `needs-human`. Nothing the loop does goes
# unreviewed, and nothing fails silently.
#
# THE REVIEW DECIDES; IT DOES NOT ACT ON THE WORLD. `ship` is a verdict, not a merge. There is no merge
# here, no send, no spend, and no network call: merging, sending or paying is a separate, named, approved
# action, and there is no code path for it in this directory. The only thing this writes is the review
# record, beside the outcome it judges.
#
# WHAT IS DETERMINISTIC AND WHAT IS NOT. The gates are deterministic. The reviewer here is deterministic
# too: each criterion is a check expressed against a line of the desk's vision, and the record cites the
# line it used so the citation can be checked. NO MODEL READS THE OUTCOME YET — a model reviewer is the
# next primitive, and this file says so rather than looking like one. What the criteria can already do is
# the part that matters most: a failed gate can never become a ship.
#
# THE VERDICT RECORD — $CLOCK_HOME/runs/<run-id>.review. Every line is a NAMED FIELD, at column 0, and the
# top-level `verdict:` is the FIRST one in the file so a reader that takes the first never takes a
# criterion's by mistake:
#
#   review: <run-id>
#   outcome: <path>
#   workflow: <workflow>
#   at: <iso>
#   verdict: ship | needs-human
#   reason: <why, in a sentence>
#   gates: <passed>/<total>
#   criteria: <n>
#   <blank>
#   criterion: <name>
#   gate: <name> — pass|fail|n/a — <evidence>
#   taste: <the vision line this criterion was judged against>
#   verdict: pass|fail
#
# USAGE:  CLOCK_HOME=... sh review/run.sh <run-id>
set -u
REVIEW_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}
RUNID=${1:-}
[ -n "$RUNID" ] || { echo "review: which run? usage: review/run.sh <run-id>" >&2; exit 2; }
OUTCOME=${2:-$CLOCK_HOME/runs/$RUNID.outcome}
RECORD="$CLOCK_HOME/runs/$RUNID.review"

SRC=$(CDPATH= cd -- "$REVIEW_DIR/.." && pwd)
VISION=${PRODUCT_VISION_FILE:-$SRC/.pi/product-vision/PRODUCT_VISION.md}

# The taste lines a criterion may cite. Each is checked to be IN the vision before it is used: a criterion
# judged against a line the vision does not hold is a criterion judged against nothing.
TASTE_RECEIPT='**A claim without a receipt.**'
TASTE_LOUD='**A silent pass.**'
taste_ok() { [ -f "$VISION" ] && grep -qF "$1" "$VISION"; }

f() { sed -n "s/^$1: *//p" "$OUTCOME" 2>/dev/null | head -1; }

# --- 1. the hard gates ----------------------------------------------------------------------------------
GATES=$(CLOCK_HOME="$CLOCK_HOME" sh "$REVIEW_DIR/gates.sh" "$OUTCOME" "$RUNID" 2>&1)
GRC=$?
GPASS=$(printf '%s\n' "$GATES" | grep -c '|pass|')
GFAIL=$(printf '%s\n' "$GATES" | grep -c '|fail|')
GNA=$(printf '%s\n' "$GATES" | grep -c '|n/a|')
GTOTAL=$(printf '%s\n' "$GATES" | grep -c '|')
# Three numbers, never one ratio: `4/5 passed` beside `verdict: ship` reads as a failure when the fifth
# gate was `n/a` — the summary must not say something the verdict contradicts.
gate_verdict() { # gate_verdict <name> -> pass|fail|n/a
  printf '%s\n' "$GATES" | awk -F'|' -v n="$1" '$1==n{print $2; exit}'
}

# --- 2. the criteria, each judged against a line of the taste --------------------------------------------
# Each criterion is a check on the gates, and each cites the vision line it was judged against. A criterion
# whose taste line is not in the vision FAILS: it was judged against nothing.
crit_lines=""; crit_count=0; crit_failed=0
criterion() { # criterion <name> <pass|fail> <taste> <gate-name>
  name=$1; verdict=$2; taste=$3; gatename=$4
  if ! taste_ok "$taste"; then verdict=fail; fi
  crit_count=$((crit_count + 1))
  [ "$verdict" = "fail" ] && crit_failed=$((crit_failed + 1))
  crit_lines="$crit_lines
criterion: $name
gate: $gatename — $(gate_verdict "$gatename") — $(printf '%s\n' "$GATES" | awk -F'|' -v n="$gatename" '$1==n{print $3; exit}')
taste: $taste
verdict: $verdict
"
}

# The receipt criterion: the outcome says what changed, and a file it names is really there.
RV=pass; gate_verdict receipt-names-the-effect | grep -q '^pass$' || RV=fail
gate_verdict receipt-artefact-exists | grep -q '^fail$' && RV=fail
criterion receipt "$RV" "$TASTE_RECEIPT" receipt-names-the-effect

# The binding criterion: the outcome belongs to the run it is reviewed under.
BV=pass; gate_verdict outcome-bound | grep -q '^pass$' || BV=fail
criterion binding "$BV" "$TASTE_RECEIPT" outcome-bound

# The loudness criterion: the worker did not fail in silence.
LV=pass; gate_verdict worker-succeeded | grep -q '^pass$' || LV=fail
criterion loudness "$LV" "$TASTE_LOUD" worker-succeeded

# --- 3. the verdict -------------------------------------------------------------------------------------
if [ "$GFAIL" -eq 0 ] && [ "$crit_failed" -eq 0 ] && [ "$GRC" -eq 0 ]; then
  VERDICT=ship
  REASON="every gate holds and every criterion passes ($GPASS gates, $crit_count criteria)"
else
  VERDICT=needs-human
  FIRST=$(printf '%s\n' "$GATES" | awk -F'|' '$2=="fail"{print $1 ": " $3; exit}')
  if [ -n "$FIRST" ]; then
    REASON="a gate failed — $FIRST"
  else
    REASON="a criterion failed ($crit_failed of $crit_count); no gate failed"
  fi
fi

{
  echo "review: $RUNID"
  echo "outcome: $OUTCOME"
  echo "workflow: $(f workflow)"
  echo "at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "verdict: $VERDICT"
  echo "reason: $REASON"
  echo "gates: $GPASS passed, $GFAIL failed, $GNA not-applicable (of $GTOTAL)"
  echo "criteria: $crit_count"
  printf '%s' "$crit_lines"
} > "$RECORD"

# Exit 0 whenever the review COMPLETED and the record was written, whatever the verdict: the verdict is
# the record's, not the exit code's. A caller that wants the decision reads `verdict:`.
echo "review: $RUNID — $VERDICT ($REASON)"
echo "review: record at $RECORD"
