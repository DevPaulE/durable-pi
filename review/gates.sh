#!/bin/sh
# review/gates.sh <outcome-path> [run-id] — THE CODE GATES.
#
# These are the hard gates: deterministic checks on the outcome the worker recorded. They run before any
# taste is consulted, and a taste verdict can only ever block or escalate — it can never turn a failed
# gate into a ship. (Source: the course's review stage, `adw_review_pr.py` — "Code runs the hard gates and
# owns every call … a taste verdict can only block or escalate; code merges only when every gate holds and
# every criterion passes.")
#
# Prints one line per gate:   <name>|<pass|fail|n/a>|<evidence>
# Exit 0 when no gate failed, 1 otherwise. A gate with nothing to check says `n/a` and says why: the desk's
# own rule is that a missing fact is loud, and a silently skipped gate is a missing fact.
set -u
OUTCOME=${1:-}
RUNID=${2:-}
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}

f() { sed -n "s/^$1: *//p" "$OUTCOME" 2>/dev/null | head -1; }
OUT=""; FAILED=0
emit() { OUT="$OUT$1|$2|$3
"; [ "$2" = "fail" ] && FAILED=1; }

if [ -z "$OUTCOME" ] || [ ! -f "$OUTCOME" ]; then
  emit outcome-present fail "no outcome at ${OUTCOME:-<none>}"
  printf '%s' "$OUT"; exit 1
fi
emit outcome-present pass "$OUTCOME"

# --- the outcome is bound to the run it came from -----------------------------------------------------
BOUND=$(f outcome)
if [ -n "$RUNID" ] && [ "$BOUND" != "$RUNID" ]; then
  emit outcome-bound fail "outcome says '$BOUND', asked to review '$RUNID'"
else
  emit outcome-bound pass "outcome=$BOUND"
fi

# --- the worker's own exit status ----------------------------------------------------------------------
RC=$(f worker_rc)
if [ "$RC" = "0" ]; then emit worker-succeeded pass "worker_rc=0"
else emit worker-succeeded fail "worker_rc=${RC:-absent}"; fi

# --- the receipt names the EFFECT, not just "done" -----------------------------------------------------
# A bare status word is not a receipt. The effect has to say something that happened; the words that mean
# nothing happened are exactly the words a lazy receipt reaches for.
EFFECT=$(f receipt | sed 's/^receipt: *//')
BARE=" done ok success successful complete completed finished nothing none n/a na "
words=0; real=0
for w in $(printf '%s' "$EFFECT" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9./_-' ' '); do
  [ -n "$w" ] || continue
  words=$((words + 1))
  case "$BARE" in *" $w "*) ;; *) real=$((real + 1));; esac
done
if [ "$words" -eq 0 ]; then emit receipt-names-the-effect fail "no receipt"
elif [ "$real" -eq 0 ]; then emit receipt-names-the-effect fail "the receipt is a bare status: '$EFFECT'"
else emit receipt-names-the-effect pass "$EFFECT"; fi

# --- a receipt that names a file must name a file that is there ------------------------------------------
# The desk's own principle, turned on the loop: a receipt is a claim, and a claim is checked.
NAMED=$(printf '%s' "$EFFECT" | tr ' ' '\n' | grep -E '(^|/)[A-Za-z0-9._-]+\.(md|txt|json|log)$' | head -1)
if [ -z "$NAMED" ]; then
  emit receipt-artefact-exists n/a "the receipt names no file, so there is none to check"
else
  FOUND=""
  for c in "$CLOCK_HOME/$NAMED" "$NAMED"; do [ -f "$c" ] && FOUND=$c && break; done
  if [ -n "$FOUND" ]; then emit receipt-artefact-exists pass "$NAMED"
  else emit receipt-artefact-exists fail "the receipt names $NAMED and it is not on disk"; fi
fi

printf '%s' "$OUT"
[ "$FAILED" -eq 0 ] || exit 1
