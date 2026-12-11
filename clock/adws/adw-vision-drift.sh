#!/bin/sh
# adw-vision-drift — the desk's own refusal, checked on a schedule.
#
# The vision the agent is handed says what the desk refuses to ship, and the first refusal is a claim
# without a receipt. A vision that quietly loses that sentence is exactly the failure the taste module
# exists to prevent, so the desk checks its own vision rather than trusting that it was written once.
#
#   plan        read the vision file and print the REQUEST: a drift, or nothing found.
#   run <id> <record>   report the finding. It does not edit the vision: a scheduled ADW reports.
set -u
PHASE=${1:-plan}
CLOCK_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
SRC=$(CDPATH= cd -- "$CLOCK_DIR/.." && pwd)
VISION=${PRODUCT_VISION_FILE:-$SRC/.pi/product-vision/PRODUCT_VISION.md}

check() {
  [ -f "$VISION" ] || { echo "MISSING"; return; }
  grep -qi 'claim without a receipt' "$VISION" || { echo "REFUSAL-GONE"; return; }
  grep -q 'recorded <id> <date>' "$VISION" || { echo "RECEIPT-SHAPE-GONE"; return; }
  echo "OK"
}

case "$PHASE" in
  plan)
    case "$(check)" in
      OK) echo "REQUEST: adw-vision-drift — the vision at $VISION still carries the refusal; nothing to fix" ;;
      MISSING) echo "REQUEST: adw-vision-drift — the vision file $VISION is missing; the agent is handed nothing" ;;
      REFUSAL-GONE) echo "REQUEST: adw-vision-drift — the vision no longer says it refuses a claim without a receipt" ;;
      *) echo "REQUEST: adw-vision-drift — the vision no longer names the receipt shape recorded <id> <date>" ;;
    esac
    ;;
  run)
    # Hand the REQUEST to the worker; it routes to the workflow and records the outcome.
    RUNID=${2:-unknown}; RECORD=${3:-}
    WORKER="$SRC/worker/run.sh"
    if [ ! -f "$WORKER" ]; then
      echo "adw-vision-drift: fault: no worker at $WORKER — the REQUEST cannot be taken" >&2
      exit 3
    fi
    exec sh "$WORKER" "$RUNID" "$RECORD"
    ;;
  *) echo "adw-vision-drift: unknown phase '$PHASE'" >&2; exit 2;;
esac
