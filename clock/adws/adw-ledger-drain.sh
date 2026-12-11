#!/bin/sh
# adw-ledger-drain — the desk's own work, found by the desk, with no one prompting it.
#
#   plan        find the work and print the run's REQUEST. No prompt is passed in, because a scheduled
#               ADW takes none: the REQUEST is what the ADW found, not what someone asked for.
#   run <id> <record>   execute. The worker that would take the REQUEST is not wired yet, and this says
#               so in its own log rather than pretending.
#
# What it looks for: the OLDEST unclosed `open` item or `follow_up` across the desk's projects — the thing
# the person left furthest behind. It reads the record, never a cache.
set -u
PHASE=${1:-plan}
CLOCK_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
SRC=$(CDPATH= cd -- "$CLOCK_DIR/.." && pwd)

# --- which desk (round 40) ----------------------------------------------------------------------------
# ONE named place: `clock/desk-root`, beside the clock that reads it. `DESK_ROOT` overrides it. There is no
# `$HOME/Desk` default any more: that directory does not exist, and a default that points at nothing is how
# the drain came to fire every five minutes and measure an empty world.
desk_root() {
  if [ -n "${DESK_ROOT:-}" ]; then printf '%s' "$DESK_ROOT"; return; fi
  awk '!/^[[:space:]]*#/ && NF { print; exit }' "$CLOCK_DIR/desk-root" 2>/dev/null
}
ROOT=$(desk_root)

# The OLDEST UNCLOSED open item or follow-up, across every project.
#
# UNCLOSED means: no line anywhere in the record names this line's id in `closes`. The id is the desk's own
# derived id — sha256 of the canonical tuple, first 8 hex — and it is computed HERE by the same recipe, in
# node, because the record is the only source (no cache, no derived state) and an approximation would be
# worse than useless: a recipe that drifted would quietly report an item the person already closed. The unit
# test pins the round trip by computing the id with the desk's own `idOf` and closing it in a fixture.
#
# This replaced an awk pass that COLLECTED the closed ids and never applied them — it could name an item the
# person had already closed, which is the silently-wrong class this desk exists to refuse. Its text
# extraction also broke on any line whose text contained a quote; JSON.parse does not.
oldest() {
  [ -d "$ROOT/projects" ] || return 0
  command -v node >/dev/null 2>&1 || { echo "adw-ledger-drain: fault: node is not on PATH; cannot read the record" >&2; return 1; }
  node -e '
    const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
    const root = process.argv[1];
    const canon = (x) => String(x ?? "").normalize("NFC").replace(/[\u00AD\u200B\u2060\uFEFF]/g, "").trim();
    const idOf = (l) => crypto.createHash("sha256")
      .update([l.date ?? "", canon(l.source), canon(l.text), l.kind ?? "note", l.capture ?? "", l.image_path ?? ""].join("\u0000"))
      .digest("hex").slice(0, 8);
    const found = [];
    const base = path.join(root, "projects");
    if (!fs.existsSync(base)) process.exit(0);
    for (const slug of fs.readdirSync(base).sort()) {
      const log = path.join(base, slug, "log.jsonl");
      if (!fs.existsSync(log)) continue;
      const lines = fs.readFileSync(log, "utf8").split("\n").filter(Boolean)
        .map((s) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean);
      const closed = new Set(lines.map((l) => l.closes).filter(Boolean));
      for (const l of lines) {
        if (l.kind !== "open" && l.kind !== "follow_up") continue;
        if (closed.has(idOf(l))) continue;
        found.push({ date: String(l.date ?? ""), slug, text: String(l.text ?? "") });
      }
    }
    found.sort((a, b) => a.date.localeCompare(b.date) || a.slug.localeCompare(b.slug));
    if (found.length) process.stdout.write(found[0].date + "\t" + found[0].slug + "\t" + found[0].text);
  ' "$ROOT"
}

case "$PHASE" in
  plan)
    if [ -z "$ROOT" ]; then
      echo "REQUEST: adw-ledger-drain — no desk root: clock/desk-root is missing and DESK_ROOT is unset"
    elif [ ! -d "$ROOT/projects" ]; then
      # A missing desk is not an empty desk. Saying "nothing to drain" about a directory that is not there
      # is the shape of the defect this round exists to fix, so it says which one is missing.
      echo "REQUEST: adw-ledger-drain — the desk root $ROOT is missing, or holds no projects/ directory"
    else
      row=$(oldest)
      if [ -n "$row" ]; then
        d=$(printf '%s' "$row" | cut -f1); s=$(printf '%s' "$row" | cut -f2); t=$(printf '%s' "$row" | cut -f3)
        echo "REQUEST: adw-ledger-drain — oldest unclosed item in $s, dated $d: $t"
      else
        echo "REQUEST: adw-ledger-drain — no unclosed item in the desk at $ROOT; nothing to drain"
      fi
    fi
    ;;
  run)
    # The REQUEST is recorded; hand it to the worker, which routes it to the workflow it names and records
    # the outcome. A missing worker is loud: a REQUEST nothing takes is the note this primitive exists to
    # turn into work.
    RUNID=${2:-unknown}; RECORD=${3:-}
    WORKER="$SRC/worker/run.sh"
    if [ ! -f "$WORKER" ]; then
      echo "adw-ledger-drain: fault: no worker at $WORKER — the REQUEST cannot be taken" >&2
      exit 3
    fi
    exec sh "$WORKER" "$RUNID" "$RECORD"
    ;;
  *) echo "adw-ledger-drain: unknown phase '$PHASE'" >&2; exit 2;;
esac
