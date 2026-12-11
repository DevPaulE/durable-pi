#!/bin/sh
# gate.sh — the red-first acceptance gate for <WO>. TEMPLATE (templates/WO/).
#
# RULES (the template's gate discipline; keep them, they were learned the hard way):
#  1. RED-FIRST. Every row is shown RED at the base commit before the build.
#  2. FACTS, NOT SENTENCES. Read a deterministic side (the record, the journal). Never grade the
#     model's prose. This was the verifier's blocking finding on the first gate.
#  3. EXIT NON-ZERO on any FAIL or UNEXERCISED. A gate that always exits 0 cannot gate.
#  4. NO MODEL-CHOICE ROWS. If the model's behaviour varies, pin the deterministic half in a unit
#     test, and treat "not exercised" as UNEXERCISED, never PASS.
#  5. THE TRUE CASE IS EXERCISED. At least one valid row, so the gate cannot pass by refusing all.
#  6. THE ROWS ARE ONE .tsv: row, verdict, command, observed, why.
#  7. READ THE ARTEFACT, NOT THE OUTPUT. Rule 2 forbids grading the MODEL's prose; this forbids grading a
#     PROGRAM's stdout, which is the same mistake with a different author. A row that greps a runner's
#     output for "skip" passes a runner that prints "skip" and runs anyway; a row that greps a rendered
#     file for a field name passes a renderer that wrote the name and no value. Read the file the program
#     wrote, and count the artefacts it produced (one run record, zero lines for a foreign host).
#     Found by the cross-vendor review of orchestrator/round33/gate.sh (Kimi, 3 blocking + 2 high): K2, K3,
#     K4 and K5 each judged a string, and only K5's own row could not tell a silent install from a refusal.
#  8. PLANT, THEN CHECK THE PLANT LANDED. A row that writes a fixture and then reads it must fail when the
#     write failed — otherwise it tests the ABSENCE of the fixture and passes on the wrong fault. The
#     round-34 gate's W3 did `mkdir -p "$H2"` and then wrote `"$H2/runs/bad.txt"`; the redirect failed
#     every run, so the row never planted a bad workflow and passed on the missing RECORD instead. Both the
#     builder and the cross-vendor reviewer found it independently. If the row cannot plant its fault, that
#     is UNEXERCISED — not PASS.
#  9. CHECK THE PAIRING, NOT JUST THE LINE. Counting one kind of line proves the file HAS that kind of line;
#     it does not prove the structure the row claims. `grep -c '^criterion:'` passes a file whose criteria
#     carry no verdicts; `grep -m1 '^verdict:'` passes a needs-human with no reason. Count the PAIRS and read
#     the SHAPE: one verdict per criterion, a reason beside a refusal, a citation that is a whole line and
#     not a fragment. Found by the cross-vendor review of orchestrator/round35/gate.sh (Kimi, 1 blocking +
#     2 high + 2 medium): V1 counted a gate line without its verdict or evidence, V3 counted criteria without
#     their verdicts, V2 matched a fragment, V4 never asserted the reason was there.
#
# USAGE:  sh gate.sh [system-src-dir]
set -u
SRC=${1:-$HOME/CHANGE-ME}
SB=${SB:-/tmp/gate-CHANGE-ME}
RES="$SB/rows.tsv"
mkdir -p "$SB"
printf 'row\tverdict\tcommand\tobserved\twhy\n' > "$RES"

row() { printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$4" "$5" >> "$RES"; }

# --- start the system under test here (fresh home/root, alternate ports; never the live one) ---------
# start() { ... }
# stop()  { ... }

# --- one row: read a FACT, not a sentence ------------------------------------------------------------
# R1) <what it checks>
#   fact=$(<read the deterministic side>)
#   case "$fact" in <good>) row R1 PASS "<command>" "$fact" "<why>" ;; *) row R1 FAIL "<command>" "$fact" "<why>" ;; esac

# --- exit non-zero on any FAIL or UNEXERCISED, AND on an empty suite (rule 3) -------------------------
# One awk, not two: the first tally that used to sit here read `for(k in c)` with `c` never populated and its
# exit status was swallowed by `2>/dev/null || true`, so a reader believed two tallies ran and one silently
# never printed. And a suite with NO data rows must not report GREEN: with no row to fail, `f` stays unset and
# the old test exited 0 — an empty gate said GREEN (found by the cross-vendor review of round 32, 2026-12-11).
# stop
awk -F'\t' 'NR>1{c[$2]++} END{for(k in c) printf "%s=%d ",k,c[k]; print ""}' "$RES"
rows=$(awk -F'\t' 'NR>1{n++} END{print n+0}' "$RES")
if [ "$rows" -eq 0 ]; then
  echo "gate: NOT GREEN — no rows were measured"; exit 1
fi
if awk -F'\t' 'NR>1 && $2!="PASS"{f=1} END{exit (f?1:0)}' "$RES"; then
  echo "gate: GREEN — every row PASS"; exit 0
else
  echo "gate: NOT GREEN — a row is FAIL or UNEXERCISED"; exit 1
fi
