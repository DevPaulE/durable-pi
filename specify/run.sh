#!/bin/sh
# specify/run.sh <round-id> [task] — THE SPECIFY STEP, as an ADW.
#
# It takes a queue task and produces a round's ROW SET: a WO whose claim is the task, acceptance rows with the
# fields, and a red-first gate beside it. Then it stops, and the round's status is PROPOSED.
#
# IT PROPOSES; IT DOES NOT SIGN, BUILD, OR APPROVE. `PROPOSED` is the only status a machine may write here.
# There is no code path in this file that writes `RULED`, `done` or `needs-human`: signing is a person's act,
# and a machine that signed its own row set would be the loudest possible version of the failure this desk
# exists to prevent. A round whose WO is already signed is not overwritten either — it is a loud fault.
#
# THE JUDGMENT IS A DRAFT, AND IT SAYS SO. The rows below are derived from the task by a template, not by a
# model: the ADW cannot reach a model without a key and an outbound call, and both need Paul's word. So the
# rows are the SHAPE of a round's acceptance — claim, rows with fields, a red-first gate, a person's
# signature — and the produced WO carries a line telling the reader that the judgment is the draft to
# replace. What the ADW is for is that the shape is always there and the gate is always red-first.
#
# USAGE:  SPECIFY_ROOT=... sh specify/run.sh <round-id> [task]
set -u
SPECIFY_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SRC=$(CDPATH= cd -- "$SPECIFY_DIR/.." && pwd)
ROOT=${SPECIFY_ROOT:-$SRC}
QUEUE=${ROUNDS_FILE:-$SRC/rounds.yaml}
TEMPLATE=${ROUND_TEMPLATE:-$SRC/templates/WO}
ID=${1:-}
[ -n "$ID" ] || { echo "specify: which round? usage: specify/run.sh <round-id> [task]" >&2; exit 2; }

# The task: given, or read from the queue by round id.
q_field() {
  awk -v want="$1" -v key="$2" '
    /^[[:space:]]*-[[:space:]]*id:[[:space:]]*/ { cur=$0; sub(/^[[:space:]]*-[[:space:]]*id:[[:space:]]*/, "", cur); gsub(/[[:space:]]+$/, "", cur) }
    cur == want && $0 ~ "^[[:space:]]*" key ":[[:space:]]*" { v=$0; sub(/^[[:space:]]*[A-Za-z_]+:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); gsub(/^"|"$/, "", v); print v; exit }
  ' "$QUEUE"
}
TASK=${2:-}
[ -n "$TASK" ] || TASK=$(q_field "$ID" task)
[ -n "$TASK" ] || { echo "specify: fault: no task given and no round '$ID' in $QUEUE" >&2; exit 3; }
case "$TASK" in *"
"*) echo "specify: fault: the task is more than one line; a round's task is one line" >&2; exit 3;; esac

RD="$ROOT/orchestrator/$ID"
mkdir -p "$RD"

# Never overwrite a signed round. A specified round may be re-specified while it is PROPOSED; once a person
# has signed it, its row set is theirs.
if [ -f "$RD/WO.md" ]; then
  EXISTING=$(grep -m1 '^status:' "$RD/WO.md" 2>/dev/null | sed 's/^status:[[:space:]]*//')
  case "$EXISTING" in
    PROPOSED*|"") ;;
    *) echo "specify: fault: $RD/WO.md is '$EXISTING', not PROPOSED — a signed round is not re-specified" >&2; exit 3;;
  esac
fi

# The verifier comes from the template, so a specified round can be cross-checked without a second step.
if [ -f "$TEMPLATE/verify.sh" ] && [ ! -f "$RD/verify.sh" ]; then cp "$TEMPLATE/verify.sh" "$RD/verify.sh"; chmod +x "$RD/verify.sh"; fi

# `|` would split a markdown row into the wrong fields; the claim and the task field keep the text as written.
ROWTASK=$(printf '%s' "$TASK" | tr '|' '/')
fill() { # fill <file> <placeholder> <value> — exact substring, never a regex
  awk -v ph="$2" -v val="$3" '
    { i = index($0, ph)
      if (i > 0) { print substr($0, 1, i - 1) val substr($0, i + length(ph)) } else print }
  ' "$1" > "$1.tmp" && mv "$1.tmp" "$1"
}

# --- the WO ---------------------------------------------------------------------------------------------
cat > "$RD/WO.md" <<'WOEOF'
# WO — <TASK> (round <ID>)

status: PROPOSED
round: <ID>
task: <TASK>
owner: pi seat (Aria)
written_at: <DATE>
base: <REPO> <COMMIT>

**THE ROWS BELOW ARE A DRAFT.** The specify ADW derived them from the task by a template, not by a model and
not by a person. They are the shape of a round's acceptance — a claim, rows with the fields, a red-first gate,
a signature — and the judgment is the part to replace. The round is `PROPOSED` until a person signs it.

## The claim
<TASK>

## The rows

| # | row | pass when | command |
|---|---|---|---|
| R1 | the round's claim is its task, verbatim | the WO's claim line carries the task text | `grep -F '<ROWTASK>' orchestrator/<ID>/WO.md` |
| R2 | the row set carries the fields | every row names a requirement, a *pass when*, and a command | `sh orchestrator/<ID>/gate.sh <src>` — row R2 |
| R3 | a person has signed the row set | the WO's `status:` is `RULED`, not `PROPOSED` | `sh orchestrator/<ID>/gate.sh <src>` — row R3 |
| R4 | the true case: the round is signed and its own gate is GREEN | both hold | `sh orchestrator/<ID>/gate.sh <src>` — row R4 |

At least one row is a **valid case** (R4), so the gate cannot pass by refusing everything.

## The red-first gates

Every row is shown **RED at the base commit** before the build. The gate produced beside this WO is RED now,
and it stays RED until a person signs the row set: `R3` and `R4` fail while the status is `PROPOSED`. That is
the whole shape of this step — **a machine proposes, a person signs, and the gate is the thing that will not
go GREEN until they do.**

## Constraints

- No push without Paul's word. Never touch the live desk (4790/4791). No outbound action.
- **The specify ADW proposes; it does not sign, build, or approve.**
- A seat never declares its own work complete; a different seat cross-checks the committed diff.

## Done means

- The rows RED at the base, GREEN at the round's commit, with both exit codes recorded.
- The unit test for the deterministic half, passing.
- `verify.sh` run by a different seat, with its receipt.

## What the specify ADW did not do

It did not sign this row set, did not build anything, and did not move the queue entry. It wrote this WO and
the gate beside it, and it stops there.
WOEOF
fill "$RD/WO.md" '<TASK>' "$TASK"
fill "$RD/WO.md" '<ID>' "$ID"
fill "$RD/WO.md" '<ROWTASK>' "$ROWTASK"
fill "$RD/WO.md" '<DATE>' "$(date -u +%Y-%m-%d)"
fill "$RD/WO.md" '<REPO>' "$(basename -- "$SRC")"
fill "$RD/WO.md" '<COMMIT>' "$(git -C "$SRC" rev-parse --short HEAD 2>/dev/null || echo unknown)"

# --- the gate, red-first by construction ----------------------------------------------------------------
cat > "$RD/gate.sh" <<'GEOF'
#!/bin/sh
# gate.sh — the acceptance gate the specify ADW produced for this round. RED until a person signs the row set.
# RULES: red-first · facts not sentences · exit non-zero on any FAIL or UNEXERCISED · read a NAMED FIELD.
# USAGE:  sh gate.sh [system-src-dir]
set -u
SRC=${1:-}
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
WO="$HERE/WO.md"
RES="${GATE_RES:-/tmp/gate-<ID>.tsv}"
printf 'row\tverdict\tcommand\tobserved\twhy\n' > "$RES"
row() { printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$4" "$5" >> "$RES"; }
field() { grep -m1 "^$1:" "$WO" 2>/dev/null | sed "s/^$1:[[:space:]]*//"; }
# awk, not sed: `sed -n '/re/{n;p;q}'` is a GNU-ism — BSD sed reads `q}` as `q` with the argument `}` and
# refuses the script, so on this machine the claim came back empty however good the WO was. A gate must run
# on the machine that builds, and it must not hide the tool's error when that error decides a verdict.
CLAIM=$(awk '/^## The claim/{getline; sub(/^[[:space:]]*/, ""); print; exit}' "$WO" 2>/dev/null)
STATUS=$(field status)
ROWS=$(grep -cE '^\| [A-Z][0-9]' "$WO" 2>/dev/null || echo 0)
FIELDS=$(grep -cE '^\| [A-Z][0-9].*\|.*\|.*\|' "$WO" 2>/dev/null || echo 0)

case "$CLAIM" in *"<TASK>"*) row R1 PASS "read the WO's claim" "claim is the task" "the round's claim is its task";; *) row R1 FAIL "read the WO's claim" "claim=${CLAIM:-none}" "the claim is not the task";; esac
if [ "$ROWS" -ge 2 ] && [ "$FIELDS" -ge 2 ]; then row R2 PASS "count the rows" "rows=$ROWS with-fields=$FIELDS" "the row set carries the fields"
else row R2 FAIL "count the rows" "rows=$ROWS with-fields=$FIELDS" "the row set lacks the fields"; fi
case "$STATUS" in RULED*) row R3 PASS "read status:" "status=$STATUS" "a person signed the row set";; *) row R3 FAIL "read status:" "status=${STATUS:-none}" "the row set is not signed — a machine proposes, a person signs";; esac
if [ "$ROWS" -ge 2 ] && [ "$FIELDS" -ge 2 ] && [ "$STATUS" = "RULED" ]; then row R4 PASS "the true case" "signed, with a row set" "the round is signed and its gate holds"
else row R4 FAIL "the true case" "status=${STATUS:-none} rows=$ROWS" "the round is not signed, or its row set is missing"; fi

awk -F'\t' 'NR>1{c[$2]++} END{for(k in c) printf "%s=%d ",k,c[k]; print ""}' "$RES"
if awk -F'\t' 'NR>1 && $2!="PASS"{f=1} END{exit (f?1:0)}' "$RES"; then
  echo "gate: GREEN — every row PASS"; exit 0
else
  echo "gate: NOT GREEN — a row is FAIL or UNEXERCISED"; exit 1
fi
GEOF
fill "$RD/gate.sh" '<ID>' "$ID"
fill "$RD/gate.sh" '<TASK>' "$TASK"
chmod +x "$RD/gate.sh"

echo "specify: proposed $RD"
echo "receipt: wrote orchestrator/$ID/WO.md and gate.sh — status PROPOSED, $(grep -cE '^\| [A-Z][0-9]' "$RD/WO.md") rows, gate RED until a person signs"
echo "specify: it proposes and does not sign: no row set was approved, nothing was built, the queue was not moved"
