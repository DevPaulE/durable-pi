/**
 * Round 40 — the drain's desk root, unit. The gate (`dpi-work/orchestrator/round40/gate.sh`) drives the same
 * path; this file pins the facts in the repo so a regression between gate runs fails loudly.
 *
 * The defect this pins: the drain read `${DESK_ROOT:-$HOME/Desk}`, and `$HOME/Desk` does not exist — so the
 * drain fired every five minutes and measured an empty world.
 *
 * Fail-first: on `9b6f225` there is no `clock/desk-root`, and the ADW's default is `$HOME/Desk`.
 *
 * The shipped config is never rewritten here: the cases that need a different config get their own copy of
 * the ADW beside their own `clock/desk-root`, so the file the live clock reads is not borrowed at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { idOf } from "../src/desk-answer.js";

const SRC = join(import.meta.dirname, "..", "..", "..");
const ADW = join(SRC, "clock", "adws", "adw-ledger-drain.sh");
const CONFIG = join(SRC, "clock", "desk-root");

const line = (date: string, kind: string, text: string, closes?: string) =>
  JSON.stringify({ date, kind, text, ...(closes ? { closes } : {}) }) + "\n";

/** A fixture desk. `items` are written into one project each, in the order given. */
function desk(items: { slug: string; log: string }[]) {
  const root = mkdtempSync(join(tmpdir(), "desk-root-"));
  for (const it of items) {
    mkdirSync(join(root, "projects", it.slug), { recursive: true });
    writeFileSync(join(root, "projects", it.slug, "log.jsonl"), it.log);
  }
  return { root, done: () => rmSync(root, { recursive: true, force: true }) };
}

const plan = (env: NodeJS.ProcessEnv) => spawnSync("sh", [ADW, "plan"], { encoding: "utf8", env: { ...process.env, ...env } });

/** The ADW beside its own clock dir, so a different `desk-root` can be exercised without touching the shipped one. */
function ownClock(deskRoot: string | null) {
  const home = mkdtempSync(join(tmpdir(), "clock-home-"));
  mkdirSync(join(home, "clock", "adws"), { recursive: true });
  cpSync(ADW, join(home, "clock", "adws", "adw-ledger-drain.sh"));
  if (deskRoot !== null) writeFileSync(join(home, "clock", "desk-root"), deskRoot + "\n");
  return { adw: join(home, "clock", "adws", "adw-ledger-drain.sh"), done: () => rmSync(home, { recursive: true, force: true }) };
}

test("R1 + R2: the root is named in one config, and its shipped value is a live desk root", () => {
  const text = readFileSync(CONFIG, "utf8");
  const value = text.split("\n")[0].trim();
  assert.ok(value.length > 0, "clock/desk-root is empty");
  assert.notEqual(value, join(homedir(), "Desk"), "the shipped value is still $HOME/Desk, which does not exist");
  assert.ok(value.startsWith("/"), `the value is not an absolute path: ${value}`);
  assert.ok(existsSync(join(value, "projects")), `the shipped value holds no projects/: ${value}`);
  // and no script falls back to $HOME/Desk any more
  assert.doesNotMatch(readFileSync(ADW, "utf8"), /DESK_ROOT:-\$HOME\/Desk/, "the ADW still defaults to $HOME/Desk");
});

test("R3: with no DESK_ROOT override, the drain reads the config's root", () => {
  const d = desk([{ slug: "garden-shed", log: line("2026-02-14", "open", "order the new pad formwork") }]);
  const c = ownClock(d.root);
  try {
    const r = spawnSync("sh", [c.adw, "plan"], { encoding: "utf8", env: { ...process.env, DESK_ROOT: "" } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /garden-shed/);
    assert.match(r.stdout, /order the new pad formwork/);
  } finally { c.done(); d.done(); }
});

test("R4: it names the OLDEST unclosed item, not the first project it walks into", () => {
  // the follow_up is older and lives in the project the walk reaches second
  const d = desk([
    { slug: "tax-desk", log: line("2026-02-20", "follow_up", "ask the builder about the drain") },
    { slug: "garden-shed", log: line("2026-02-14", "open", "order the new pad formwork") },
  ]);
  try {
    const r = plan({ DESK_ROOT: d.root });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /order the new pad formwork/, "the oldest item was not the one named");
    assert.doesNotMatch(r.stdout, /ask the builder about the drain/);
  } finally { d.done(); }
});

test("R4: a closed item is not an unclosed one — pinned against the desk's OWN id recipe", () => {
  // The id is the desk's derived id, computed here with the desk's own `idOf`. If the drain's recipe drifts
  // from the desk's, this test fails: a drifting recipe would quietly name an item the person already closed.
  const item = line("2026-02-14", "open", "order the new pad formwork");
  const id = idOf(JSON.parse(item));
  assert.match(id, /^[0-9a-f]{8}$/);
  const d = desk([
    { slug: "garden-shed", log: item + line("2026-03-01", "note", "the formwork arrived", id) },
    { slug: "tax-desk", log: line("2026-02-20", "follow_up", "ask the builder about the drain") },
  ]);
  try {
    const r = plan({ DESK_ROOT: d.root });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /ask the builder about the drain/, "the only unclosed item was not named");
    assert.doesNotMatch(r.stdout, /order the new pad formwork/, "it named an item that is already closed");
  } finally { d.done(); }
});

test("R4: a line whose text contains a quote is read, not mangled", () => {
  const d = desk([{ slug: "garden-shed", log: line("2026-02-14", "open", 'order the 6" pad formwork') }]);
  try {
    const r = plan({ DESK_ROOT: d.root });
    assert.match(r.stdout, /order the 6" pad formwork/);
  } finally { d.done(); }
});

test("a missing desk root says it is missing — not that the desk is empty", () => {
  const d = desk([]);
  const gone = join(d.root, "not-here");
  try {
    const r = plan({ DESK_ROOT: gone });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /is missing/, "a missing desk read as an empty one");
    assert.doesNotMatch(r.stdout, /no unclosed item/);
  } finally { d.done(); }
});

test("with no config and no override, it says so rather than guessing a root", () => {
  const c = ownClock(null);
  try {
    const r = spawnSync("sh", [c.adw, "plan"], { encoding: "utf8", env: { ...process.env, DESK_ROOT: "" } });
    assert.match(r.stdout, /no desk root/);
  } finally { c.done(); }
});

test("R5: the full tick records a REQUEST naming the item — and the desk is not written to", () => {
  const d = desk([{ slug: "garden-shed", log: line("2026-02-14", "open", "order the new pad formwork") }]);
  const home = mkdtempSync(join(tmpdir(), "drain-home-"));
  try {
    const before = readdirSync(join(d.root, "projects", "garden-shed"));
    const r = spawnSync("sh", [join(SRC, "clock", "run.sh"), "adw-ledger-drain"], {
      encoding: "utf8",
      env: { ...process.env, CLOCK_HOME: home, DESK_ROOT: d.root, CLOCK_MIN_RUN_SECONDS: "0" },
    });
    assert.equal(r.status, 0, r.stderr);
    const record = readdirSync(join(home, "runs")).find((f) => f.endsWith(".txt"));
    assert.ok(record, "no run record");
    const text = readFileSync(join(home, "runs", record!), "utf8");
    assert.match(text, /^REQUEST: adw-ledger-drain — oldest unclosed item in garden-shed, dated 2026-02-14: order the new pad formwork$/m);
    // the drain reads the record; it never writes it
    assert.deepEqual(readdirSync(join(d.root, "projects", "garden-shed")), before, "the drain wrote into the desk");
    assert.equal(readFileSync(join(d.root, "projects", "garden-shed", "log.jsonl"), "utf8"), line("2026-02-14", "open", "order the new pad formwork"), "the log changed");
  } finally { rmSync(home, { recursive: true, force: true }); d.done(); }
});
