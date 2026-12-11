#!/bin/sh
# verify/run.sh <round-id> <commit> — THE VERIFY STEP, as an ADW.
#
# It clones the round's commit FRESH, runs the round's gate against that clone, and writes a receipt: the
# commit, the gate, the verdict, and the rows. Then it stops.
#
# IT DOES NOT TAKE THE BUILDER'S TREE OR THE BUILDER'S WORD. The clone is made from the repo, not from a
# working tree; the receipt names the commit, the clone's HEAD, whether the clone's tree was clean, and the
# gate's own hash. A receipt that says "GREEN" is a statement about a commit, and the commit is in it.
#
# THREE RULES, ALL BOUGHT THIS SESSION:
#   * A RED GATE IS THE NORMAL CASE AND MUST NOT STOP THE RUN (round 37). The gate's exit status is captured
#     and recorded; it never ends the verify. The receipt's `verdict:` carries the decision, and the exit
#     code carries only "did the verify complete".
#   * A GATE MUST NOT DESTROY THE ARTEFACT IT TESTS (round 38). A round's gate may write into the tree it is
#     pointed at — round 36's moves the queue's state, round 38's truncates a config. So the gate runs against
#     the throwaway clone, with ROUNDS_ROOT / CLOCK_HOME / SB pointed at a sandbox, and the WORK repo is never
#     handed to it at all.
#   * NEVER `sed -n '/re/{n;p;q}'` (round 37): BSD sed refuses it. This file reads fields with grep, and lines
#     after a match with awk.
#
# IT VERIFIES; IT DOES NOT BUILD, SIGN, OR APPROVE. It writes one receipt and changes nothing else.
#
# USAGE:  VERIFY_ROOT=... sh verify/run.sh <round-id> [commit]
set -u
VERIFY_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SRC=$(CDPATH= cd -- "$VERIFY_DIR/.." && pwd)

RID=${1:-}
COMMIT=${2:-}
[ -n "$RID" ] || { echo "verify: which round? usage: verify/run.sh <round-id> [commit]" >&2; exit 2; }

# The two repos are different and both are named. The BUILD repo holds the commit under test; the WORK repo
# holds the rounds and their gates. Round 38's finding is exactly this split, so it is stated here rather
# than assumed: `clock/rounds-root` names the work repo's orchestrator directory, and its parent is the repo.
BUILD_REPO=${BUILD_REPO:-$SRC}
# The QUEUE lives in this repo (it is what the clock reads); the ROUNDS live where `clock/rounds-root` says.
# Two files, two places — naming the wrong one for either is exactly the round-38 defect, so they are named
# separately here rather than assumed to be the same tree.
QUEUE=${ROUNDS_FILE:-$SRC/rounds.yaml}
ROOT_DIR=$(awk '!/^[[:space:]]*#/ && NF { print; exit }' "$SRC/clock/rounds-root" 2>/dev/null)
WORK_REPO=${WORK_REPO:-${ROOT_DIR%/*}}
VERIFY_ROOT=${VERIFY_ROOT:-$SRC/verify/receipts}
[ -n "$COMMIT" ] || COMMIT=$(git -C "$BUILD_REPO" rev-parse --short HEAD 2>/dev/null || echo "")
[ -n "$COMMIT" ] || { echo "verify: no commit to verify in $BUILD_REPO" >&2; exit 3; }
mkdir -p "$VERIFY_ROOT"

field() { grep -m1 "^$1:" "$2" 2>/dev/null | sed "s/^$1:[[:space:]]*//"; }
hash_of() { shasum -a 256 "$1" 2>/dev/null | cut -d' ' -f1 || sha256sum "$1" 2>/dev/null | cut -d' ' -f1; }

# --- the round's gate, from the queue ---------------------------------------------------------------------
GATE_PATH=$(awk -v want="$RID" '
  /^[[:space:]]*-[[:space:]]*id:[[:space:]]*/ { cur=$0; sub(/^[[:space:]]*-[[:space:]]*id:[[:space:]]*/, "", cur); gsub(/[[:space:]]+$/, "", cur) }
  cur == want && $0 ~ "^[[:space:]]*gate:[[:space:]]*" { v=$0; sub(/^[[:space:]]*gate:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); print v; exit }
' "$QUEUE" 2>/dev/null)
[ -n "$GATE_PATH" ] || { echo "verify: fault: no round '$RID' in $QUEUE" >&2; exit 3; }
GATE="$WORK_REPO/$GATE_PATH"
[ -f "$GATE" ] || { echo "verify: fault: round $RID names gate $GATE_PATH and it is not at $GATE" >&2; exit 3; }

# --- a fresh clone of the commit. Not the builder's tree, and not a copy of one. ---------------------------
CLONE=$(mktemp -d "${TMPDIR:-/tmp}/verify-clone-XXXXXX")
SANDBOX=$(mktemp -d "${TMPDIR:-/tmp}/verify-sandbox-XXXXXX")
if ! git clone -q --no-hardlinks "$BUILD_REPO" "$CLONE" 2>/dev/null; then
  echo "verify: fault: could not clone $BUILD_REPO" >&2; exit 3
fi
if ! git -C "$CLONE" checkout -q "$COMMIT" 2>/dev/null; then
  echo "verify: fault: $BUILD_REPO has no commit '$COMMIT'" >&2; exit 3
fi
HEAD=$(git -C "$CLONE" rev-parse --short HEAD 2>/dev/null || echo unknown)
DIRTY=$(git -C "$CLONE" status --porcelain 2>/dev/null | wc -l | tr -d ' ')
TREE=clean
[ "$DIRTY" = "0" ] || TREE="dirty ($DIRTY entries)"

# --- run the round's gate against the clone, sandboxed ----------------------------------------------------
# The gate is pointed at the CLONE, and every root it could write through is pointed at the sandbox: the
# WORK repo is never in reach. A RED gate is expected and its status is recorded, not raised.
GATE_RC=0
GATE_OUT=$(cd "$SANDBOX" && ROUNDS_ROOT="$SANDBOX/rounds" CLOCK_HOME="$SANDBOX/clock" SB="$SANDBOX/sb" \
  sh "$GATE" "$CLONE" 2>&1) || GATE_RC=$?
ROWS="$SANDBOX/sb/rows.tsv"
NPASS=0; NFAIL=0; NROWS=0
if [ -f "$ROWS" ]; then
  NROWS=$(awk -F'\t' 'NR>1{n++} END{print n+0}' "$ROWS")
  NPASS=$(awk -F'\t' 'NR>1 && $2=="PASS"{n++} END{print n+0}' "$ROWS")
  NFAIL=$(awk -F'\t' 'NR>1 && $2!="PASS"{n++} END{print n+0}' "$ROWS")
fi

# The verdict is about the round, not about the run. No rows at all is not a verdict: the gate did not run,
# and saying RED there would blame the round for the harness.
if [ "$GATE_RC" = "0" ] && [ "$NROWS" -gt 0 ]; then VERDICT=GREEN
elif [ "$NROWS" -gt 0 ]; then VERDICT=RED
else VERDICT=needs-human; fi

# --- the receipt -----------------------------------------------------------------------------------------
REC="$VERIFY_ROOT/$RID-$HEAD.md"
{
  echo "commit: $COMMIT"
  echo "round: $RID"
  echo "gate: $GATE_PATH"
  echo "gate_sha256: $(hash_of "$GATE")"
  echo "build_repo: $BUILD_REPO"
  echo "clone: $CLONE"
  echo "clone_head: $HEAD"
  echo "clone_tree: $TREE"
  echo "sandbox: $SANDBOX"
  echo "gate_exit: $GATE_RC"
  echo "verdict: $VERDICT"
  echo "rows: $NROWS ($NPASS passed, $NFAIL failed or unexercised)"
  echo "at: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo
  echo "## What was verified"
  echo
  echo "A fresh clone of \`$BUILD_REPO\` at \`$COMMIT\` (HEAD \`$HEAD\`, tree $TREE), judged by"
  echo "\`$GATE_PATH\` from the work repo \`$WORK_REPO\`. The builder's tree was not read and the builder's"
  echo "word was not taken: this receipt is about a commit."
  echo
  echo "The gate ran sandboxed — \`ROUNDS_ROOT\`, \`CLOCK_HOME\` and \`SB\` all pointed inside \`$SANDBOX\` — so"
  echo "a gate that writes to the tree it is pointed at wrote to the throwaway clone and the sandbox, and"
  echo "never to the work repo. Its exit status was $GATE_RC: a RED gate is the normal case and did not stop"
  echo "this run."
  echo
  echo "## The rows"
  echo
  if [ -f "$ROWS" ]; then cat "$ROWS"; else echo "(the gate wrote no rows — that is why the verdict is needs-human)"; fi
  echo
  echo "## The gate's output"
  echo
  echo '```'
  printf '%s\n' "$GATE_OUT"
  echo '```'
} > "$REC"

echo "verify: $RID at $COMMIT — $VERDICT ($NPASS passed, $NFAIL not)"
echo "verify: receipt at $REC"
echo "verify: clone kept at $CLONE (the receipt names it); the work repo was not written to"
