#!/bin/sh
# verify.sh — the independent verifier for this WO. TEMPLATE (templates/WO/).
#
# The verifier does NOT build, and does NOT author gates it audits (gate-author != builder).
# It clones the repo fresh, runs this gate against that clone in its own scratch, reviews the gate
# with a DIFFERENT vendor than its writer, and writes a receipt. A run WITHOUT a RED-first canary is
# a lead, not a verdict; say so.
#
# USAGE:  sh verify.sh [--commit <C>] [--writer-vendor <V>] [--no-review]
exec "$(dirname "$0")/../../tools/verify-claim.sh" "$(dirname "$0")/gate.sh" "$@"
