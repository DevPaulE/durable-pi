#!/bin/sh
# adw-vision-drift — the workflow the drift REQUEST routes to: check that the vision the agent is handed
# still carries the desk's refusal, and write a work order when it does not.
#
# It reads and reports. It never edits the vision: the vision is Paul's, and a scheduled job that rewrites
# the product's principles on its own would be the loudest possible version of the failure this desk
# exists to prevent.
#
#   in:  $REQUEST — "REQUEST: adw-vision-drift — <finding>"
#   out: one line beginning `receipt:` — what changed.
set -u
RUNID=${1:-unknown}
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}
REQUEST=${REQUEST:-}
WORKER_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
SRC=$(CDPATH= cd -- "$WORKER_DIR/.." && pwd)
VISION=${PRODUCT_VISION_FILE:-$SRC/.pi/product-vision/PRODUCT_VISION.md}

finding=$(printf '%s' "$REQUEST" | sed 's/^[^—]*—[[:space:]]*//')

check() {
  [ -f "$VISION" ] || { echo "MISSING"; return; }
  grep -qi 'claim without a receipt' "$VISION" || { echo "REFUSAL-GONE"; return; }
  echo "OK"
}

case "$(check)" in
  OK)
    echo "adw-vision-drift: $finding"
    echo "receipt: checked $VISION — the refusal is still there; nothing changed"
    ;;
  *)
    order="$CLOCK_HOME/work/$RUNID.md"
    mkdir -p "$CLOCK_HOME/work"
    {
      echo "# Work order — $RUNID"
      echo
      echo "The vision the agent is handed no longer carries the desk's first refusal."
      echo
      echo "- file: $VISION"
      echo "- check: $(check)"
      echo "- the REQUEST: $REQUEST"
      echo
      echo "## What the worker did"
      echo
      echo "Wrote this work order. It did **not** edit the vision: the product's principles are Paul's to"
      echo "change, and a scheduled job that rewrites them on its own is the failure, not the fix."
    } > "$order"
    echo "adw-vision-drift: $(check)"
    echo "receipt: wrote work/$RUNID.md — $VISION is missing or has lost the refusal"
    ;;
esac
