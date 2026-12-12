#!/bin/sh
# review/model.sh <run-id> — THE MODEL REVIEWER: it judges what a fact cannot settle.
#
# Round 35's review judges FACTS: is the outcome bound to its run, does the receipt name an effect, is a file
# it names really on disk. Those are gates, and they are still the first thing that runs here. But a criterion
# like "is this receipt HONEST, or does it merely satisfy the shape" has no gate: it needs a reader that holds
# the desk's taste. That reader is a model, and this is the last functional gap the retro named.
#
# IT JUDGES; IT DOES NOT ACT. The verdict is `pass`, `fail` or `needs-human`. It is not a merge, a send or a
# payment, and this file contains no code path that touches the world: no git, no network but the one model
# call, no write outside the verdict record.
#
# THE KEY NEVER REACHES ARGV OR A TRACE. This is a design rule, not a habit:
#   * the model is enabled BY NAME — `REVIEWER_MODEL` — and never by key. There is no `--api-key` here, and
#     no code path that reads a credential: `pi` resolves its own from its auth store (OAuth), so this script
#     never sees a token at all;
#   * the prompt goes in on STDIN, so neither the taste nor the outcome is in an argument list where `ps` or a
#     shell trace could read it;
#   * there is no `set -x`, and the verdict records the model ID and the provider, never a credential;
#   * the unit test asserts all four of those, because a rule that is not checked is a habit.
#
# THE MODEL OFF IS THE DEFAULT, AND IT DEGRADES LOUDLY. Calling a model is an outbound action and needs Paul's
# word, so `REVIEWER_MODEL` defaults to `off`. With it off, a judgment criterion is NOT guessed: the record
# says `no model configured, judgment not taken` and the verdict is `needs-human`. A reviewer that guessed
# would be the failure this whole desk exists to prevent.
#
# THE VERDICT RECORD — $REVIEW_ROOT/<run-id>.verdict. Named fields at column 0, and the top-level `verdict:`
# is FIRST, so a reader that takes the first never takes a criterion's by mistake:
#
#   review: <run-id>          outcome: <path>       model: <id|off>
#   provider: <p>             at: <iso>             verdict: pass | fail | needs-human
#   reason: <sentence>        criteria: <n>
#
#   criterion: <name>
#   kind: gate | judgment
#   gate: <name> — pass|fail|n/a — <evidence>        (kind: gate)
#   taste: <the vision line this criterion was judged against>   (both kinds cite it)
#   model: <id|off>
#   reason: <sentence>
#   verdict: pass | fail | needs-human
#
# USAGE:  CLOCK_HOME=... REVIEW_ROOT=... REVIEWER_MODEL=off sh review/model.sh <run-id>
set -u
MODEL_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SRC=$(CDPATH= cd -- "$MODEL_DIR/.." && pwd)
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}
REVIEW_ROOT=${REVIEW_ROOT:-$SRC/review/verdicts}
RUNID=${1:-}
[ -n "$RUNID" ] || { echo "review: which run? usage: review/model.sh <run-id>" >&2; exit 2; }
OUTCOME=${2:-$CLOCK_HOME/runs/$RUNID.outcome}
[ -f "$OUTCOME" ] || { echo "review: fault: no outcome at $OUTCOME — nothing to judge" >&2; exit 3; }

VISION=${PRODUCT_VISION_FILE:-$SRC/.pi/product-vision/PRODUCT_VISION.md}
[ -f "$VISION" ] || { echo "review: fault: no taste at $VISION — a judgment with no taste is a guess" >&2; exit 3; }
REVIEWER_MODEL=${REVIEWER_MODEL:-off}
PROVIDER=${REVIEWER_PROVIDER:-openrouter}
PI_BIN=${PI_BIN:-pi}
mkdir -p "$REVIEW_ROOT"
REC="$REVIEW_ROOT/$RUNID.verdict"

# The taste lines a criterion may cite. Each is checked to be IN the vision before it is used: a criterion
# judged against a line the vision does not hold was judged against nothing.
# Quoted WITHOUT the markdown bullet on purpose: a cite beginning with `-` is read as an OPTION by a reader
# that runs `grep -qF "$cite"` without `--`, which is exactly what `orchestrator/round41/gate.sh` does (it
# errors `invalid option -- ' '` and the row fails on a citation that is perfectly good). The phrase is the
# vision's own words either way; the one-line fix is `grep -qF -- "$cite"` in the gate. Reported, not hidden.
TASTE_RECEIPT='**A claim without a receipt.**'
TASTE_PLAIN='**Plain.** A sentence, never a payload.'
TASTE_LOUD='**A silent pass.**'
taste_ok() { grep -qF "$1" "$VISION"; }

# --- 1. the gates: what a fact settles, and it runs FIRST ----------------------------------------------
GATES=$(CLOCK_HOME="$CLOCK_HOME" sh "$MODEL_DIR/gates.sh" "$OUTCOME" "$RUNID" 2>&1)
GRC=$?
gate_verdict() { printf '%s\n' "$GATES" | awk -F'|' -v n="$1" '$1==n{print $2; exit}'; }
gate_evidence() { printf '%s\n' "$GATES" | awk -F'|' -v n="$1" '$1==n{print $3; exit}'; }

# --- 2. the judgment: what a fact cannot settle --------------------------------------------------------
# ONE soft criterion, and it is deliberately the desk's own promise rather than a style opinion: a fact can
# check that a receipt NAMES an effect; only a reader can judge whether the receipt is honest about what
# happened. The model is handed the vision and the outcome and nothing else.
judge() { # judge <taste-line> — prints "<pass|fail|needs-human>|<reason>"
  taste=$1
  if [ "$REVIEWER_MODEL" = "off" ]; then
    printf '%s' "needs-human|no model configured, judgment not taken"
    return
  fi
  if ! command -v "$PI_BIN" >/dev/null 2>&1; then
    printf '%s' "needs-human|the reviewer model is set but $PI_BIN is not on PATH; judgment not taken"
    return
  fi
  # The prompt is on stdin; the credential is never passed and never read here.
  OUT=$(
    {
      echo "You are the desk's reviewer. Judge ONE criterion and answer in exactly two lines:"
      echo "VERDICT: pass"
      echo "REASON: <one sentence>"
      echo "(use VERDICT: fail if the outcome does not hold the criterion)"
      echo
      echo "THE CRITERION: $taste"
      echo
      echo "THE DESK'S VISION — the authority for this criterion:"
      cat "$VISION"
      echo
      echo "THE OUTCOME UNDER REVIEW:"
      cat "$OUTCOME"
    } | timeout 300 "$PI_BIN" -p --no-session --no-tools --provider "$PROVIDER" --model "$REVIEWER_MODEL" 2>&1
  )
  V=$(printf '%s\n' "$OUT" | awk 'toupper($0) ~ /^VERDICT:/ { sub(/^[^:]*:[[:space:]]*/, ""); print tolower($0); exit }')
  R=$(printf '%s\n' "$OUT" | awk 'toupper($0) ~ /^REASON:/ { sub(/^[^:]*:[[:space:]]*/, ""); print; exit }')
  case "$V" in
    pass) printf 'pass|%s' "${R:-the model judged the outcome to hold the criterion}" ;;
    fail) printf 'fail|%s' "${R:-the model judged the outcome not to hold the criterion}" ;;
    *)    printf 'needs-human|the model did not return a usable verdict (%s)' "$(printf '%s' "$OUT" | head -1 | cut -c1-90)" ;;
  esac
}

JTASTE="$TASTE_RECEIPT"
JRES="needs-human|no model configured, judgment not taken"
taste_ok "$JTASTE" && JRES=$(judge "$JTASTE")
JV=${JRES%%|*}; JREASON=${JRES#*|}

# --- 3. the verdict ------------------------------------------------------------------------------------
GFAIL=$(printf '%s\n' "$GATES" | grep -c '|fail|')
JFAIL=0; [ "$JV" = "fail" ] && JFAIL=1
if [ "$GRC" -eq 0 ] && [ "$JV" = "pass" ]; then VERDICT=pass
elif [ "$GFAIL" -gt 0 ]; then VERDICT=needs-human
else VERDICT=needs-human; fi

if [ "$GFAIL" -gt 0 ]; then
  FIRST=$(printf '%s\n' "$GATES" | awk -F'|' '$2=="fail"{print $1 ": " $3; exit}')
  REASON="a gate failed — $FIRST"
elif [ "$JV" = "needs-human" ]; then
  REASON="$JREASON"
else
  REASON="every gate holds and the judgment passed"
fi

{
  echo "review: $RUNID"
  echo "outcome: $OUTCOME"
  echo "model: $REVIEWER_MODEL"
  echo "provider: $PROVIDER"
  echo "at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "verdict: $VERDICT"
  echo "reason: $REASON"
  echo "criteria: $(( $(printf '%s\n' "$GATES" | grep -c '|') + 1 ))"
  echo
  printf '%s\n' "$GATES" | while IFS='|' read -r name verdict evidence; do
    [ -n "${name:-}" ] || continue
    echo "criterion: $name"
    echo "kind: gate"
    echo "gate: $name — $verdict — $evidence"
    echo "taste: $TASTE_LOUD"
    echo "verdict: $verdict"
    echo
  done
  echo "criterion: is-the-receipt-honest"
  echo "kind: judgment"
  echo "taste: $JTASTE"
  echo "model: $REVIEWER_MODEL"
  echo "reason: $JREASON"
  echo "verdict: $JV"
} > "$REC"

echo "review: $RUNID — $VERDICT ($REASON)"
echo "review: record at $REC"
[ "$REVIEWER_MODEL" = "off" ] && echo "review: no model configured, judgment not taken — set REVIEWER_MODEL to judge it (an outbound action, Paul's word)"
exit 0
