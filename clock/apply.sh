#!/bin/sh
# clock/apply.sh [--hostname H] [--print] — RENDER the schedule for one host. Never install.
#
# The clock does not install itself anywhere. This script renders the block for the host it is asked
# about and writes it to $CLOCK_HOME/crontab.rendered. Nothing here runs `crontab`, and there is no code
# path that writes to any scheduler: installing is a separate, named, approved action that needs Paul's
# word, and it is not in this file.
#
# A host that owns no entry in this schedule gets nothing rendered and nothing written. That is the
# source's rule (`cron apply` skips entries for other hosts, so a workstation never installs them) and
# the reason this is safe to run on a laptop.
#
# USAGE:  CLOCK_HOME=... sh apply.sh [--hostname H] [--print]
set -u
CLOCK_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CLOCK_HOME=${CLOCK_HOME:-$HOME/.dpi-clock}
HOST=${CLOCK_HOSTNAME:-$(hostname -s 2>/dev/null || hostname)}
PRINT=0
while [ $# -gt 0 ]; do
  case "$1" in
    --hostname) HOST=${2:-}; shift 2;;
    --print) PRINT=1; shift;;
    --install)
      echo "apply: refused. The clock renders; it does not install. Installing a schedule on a host is a" >&2
      echo "apply: separate, named action that needs Paul's word, and it is not implemented here. Nothing was written." >&2
      exit 2;;
    *) echo "apply: unknown argument $1" >&2; exit 2;;
  esac
done
[ -n "$HOST" ] || { echo "apply: --hostname needs a value" >&2; exit 2; }

# --- every entry, in file order, with no yaml dependency ----------------------------------------------
entries() { # id box cron workflow enabled delay_in_seconds
  awk '
    /^[[:space:]]*-[[:space:]]*id:[[:space:]]*/ { if (id != "") print id "|" box "|" cron "|" wf "|" en "|" dl;
      id=$0; sub(/^[[:space:]]*-[[:space:]]*id:[[:space:]]*/, "", id); gsub(/[[:space:]]+$/, "", id); box=""; cron=""; wf=""; en="true"; dl="0" }
    /^[[:space:]]*box:[[:space:]]*/ { v=$0; sub(/^[[:space:]]*box:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); box=v }
    /^[[:space:]]*cron:[[:space:]]*/ { v=$0; sub(/^[[:space:]]*cron:[[:space:]]*/, "", v); gsub(/^"|"$/, "", v); gsub(/[[:space:]]+$/, "", v); cron=v }
    /^[[:space:]]*workflow:[[:space:]]*/ { v=$0; sub(/^[[:space:]]*workflow:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); wf=v }
    /^[[:space:]]*enabled:[[:space:]]*/ { v=$0; sub(/^[[:space:]]*enabled:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); en=v }
    /^[[:space:]]*delay_in_seconds:[[:space:]]*/ { v=$0; sub(/^[[:space:]]*delay_in_seconds:[[:space:]]*/, "", v); gsub(/[[:space:]]+$/, "", v); dl=v }
    END { if (id != "") print id "|" box "|" cron "|" wf "|" en "|" dl }
  ' "$CLOCK_DIR/crons.yaml"
}

# The cron field carries spaces, so the rows are read LINE BY LINE and split on `|` — never word-split.
# A here-doc keeps the loop in this shell, so the counters and the block survive it.
MINE=0
TOTAL=0
BLOCK=""
while IFS='|' read -r id box cron wf en dl; do
  [ -n "$id" ] || continue
  TOTAL=$((TOTAL + 1))
  [ "$box" = "$HOST" ] || continue
  [ "$en" = "true" ] || continue
  MINE=$((MINE + 1))
  prefix=""
  if [ "${dl:-0}" -gt 0 ] 2>/dev/null; then prefix="sleep $dl && "; fi
  BLOCK="$BLOCK$cron $prefix$CLOCK_DIR/run.sh $id
"
done <<EOF
$(entries)
EOF

if [ "$MINE" -eq 0 ]; then
  # No entry in this schedule belongs to this host. Nothing is rendered, nothing is written, and no entry
  # id is printed — a foreign host learns nothing about another host's work from this command.
  echo "apply: host $HOST — no entry in this schedule belongs to it; nothing was rendered and nothing was written"
  exit 0
fi

mkdir -p "$CLOCK_HOME"
printf '# rendered by clock/apply.sh for %s at %s\n%s' "$HOST" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$BLOCK" > "$CLOCK_HOME/crontab.rendered"
echo "apply: host $HOST — $MINE of $TOTAL entries belong to it; rendered to $CLOCK_HOME/crontab.rendered"
[ "$PRINT" = 1 ] && printf '%s' "$BLOCK"
echo "apply: nothing was written to any scheduler. Installing is a separate, named action."
