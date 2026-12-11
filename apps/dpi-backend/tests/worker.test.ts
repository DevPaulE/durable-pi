/**
 * Round 34 — the worker, unit. The gate (`dpi-work/orchestrator/round34/gate.sh`) drives the same path
 * through the clock's own tick; this file pins the facts in the repo so a regression between gate runs
 * fails loudly, and it covers the one row the gate cannot reach (see the note on W3 below).
 *
 * Fail-first: on `454fdac` there is no `worker/`, so every case here fails on the missing script.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..", "..");
const CLOCK = join(SRC, "clock");
const WORKER = join(SRC, "worker", "run.sh");
const ID = "adw-ledger-drain";

function scratch() {
  const home = mkdtempSync(join(tmpdir(), "worker-home-"));
  const desk = mkdtempSync(join(tmpdir(), "worker-desk-"));
  return { home, desk, done: () => { rmSync(home, { recursive: true, force: true }); rmSync(desk, { recursive: true, force: true }); } };
}

/** A desk record with one unclosed open item, so the drain has real work. */
function plantedDesk(desk: string) {
  const dir = join(desk, "projects", "garden-shed");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "log.jsonl"),
    JSON.stringify({ date: "2026-02-26", source: "call transcript 2026-02-26", text: "Order the new pad formwork.", kind: "open" }) + "\n",
  );
}

/** One full tick: the clock fires the ADW, the ADW hands the REQUEST to the worker. */
function tick(home: string, desk: string) {
  return spawnSync("sh", [join(CLOCK, "run.sh"), ID], {
    encoding: "utf8",
    env: { ...process.env, CLOCK_HOME: home, DESK_ROOT: desk, CLOCK_MIN_RUN_SECONDS: "0" },
  });
}

/**
 * The clock's tick backgrounds the run; wait for the outcome to land COMPLETE.
 *
 * Waiting for the file to exist is not enough: the redirect creates it empty and fills it a moment later,
 * so a reader can catch a half-written outcome and report a missing receipt. It waits for the last field
 * the worker writes.
 */
async function settled(home: string, ms = 8000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const runs = existsSync(join(home, "runs")) ? readdirSync(join(home, "runs")) : [];
    for (const f of runs.filter((x) => x.endsWith(".outcome"))) {
      const text = readFileSync(join(home, "runs", f), "utf8");
      if (/^worker_rc: /m.test(text) && /^receipt: /m.test(text)) return f;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return "";
}

test("W1 + W5: a tick routes the REQUEST to the workflow it names and lands an outcome", async () => {
  const s = scratch();
  try {
    plantedDesk(s.desk);
    const t = tick(s.home, s.desk);
    assert.equal(t.status, 0, t.stderr);
    const outcomeFile = await settled(s.home);
    assert.ok(outcomeFile, "no outcome landed");
    const outcome = readFileSync(join(s.home, "runs", outcomeFile), "utf8");
    assert.match(outcome, /^outcome: /m);
    assert.match(outcome, /^workflow: adw-ledger-drain$/m);
    assert.match(outcome, /^worker_rc: 0$/m);
  } finally { s.done(); }
});

test("W2: the outcome is bound to the run id it came from", async () => {
  const s = scratch();
  try {
    plantedDesk(s.desk);
    tick(s.home, s.desk);
    const outcomeFile = await settled(s.home);
    const runid = outcomeFile.replace(/\.outcome$/, "");
    const outcome = readFileSync(join(s.home, "runs", outcomeFile), "utf8");
    assert.match(outcome, new RegExp(`^outcome: ${runid}$`, "m"));
    // and the run record with that id exists beside it
    assert.ok(existsSync(join(s.home, "runs", `${runid}.txt`)), "the outcome is not bound to a real run");
  } finally { s.done(); }
});

test("W4: the outcome carries a receipt naming the effect, and the work order is on disk", async () => {
  const s = scratch();
  try {
    plantedDesk(s.desk);
    tick(s.home, s.desk);
    const outcomeFile = await settled(s.home);
    const runid = outcomeFile.replace(/\.outcome$/, "");
    const outcome = readFileSync(join(s.home, "runs", outcomeFile), "utf8");
    assert.match(outcome, /^receipt: wrote work\/.*\.md — claimed garden-shed, line dated 2026-02-26/m);
    // the receipt names a file that is actually there, with the item the REQUEST found
    const order = readFileSync(join(s.home, "work", `${runid}.md`), "utf8");
    assert.match(order, /garden-shed/);
    assert.match(order, /Order the new pad formwork\./);
    // and the worker did not touch the desk's own record: reading is not writing
    assert.equal(readdirSync(join(s.desk, "projects", "garden-shed")).filter((f) => f !== "log.jsonl").length, 0);
  } finally { s.done(); }
});

test("W3: a REQUEST whose workflow does not exist is a loud fault naming it", () => {
  const s = scratch();
  try {
    mkdirSync(join(s.home, "runs"), { recursive: true });
    writeFileSync(join(s.home, "runs", "bad.txt"), "run: bad\nentry: bad\nworkflow: no-such-workflow\nbox: desk\n");
    const r = spawnSync("sh", [WORKER, "bad"], { encoding: "utf8", env: { ...process.env, CLOCK_HOME: s.home } });
    assert.notEqual(r.status, 0, "a missing workflow was accepted");
    assert.match(r.stderr, /no workflow named 'no-such-workflow'/);
    // The gate's own W3 plants this record and the plant never lands — `mkdir -p "$H2"` without "$H2/runs",
    // so the redirect fails and the row exercises a MISSING RECORD, not a missing workflow. That is why this
    // case is here: it is the row's claim, tested where the gate cannot reach it. Reported, not papered over.
  } finally { s.done(); }
});

test("a missing run record is its own loud fault, and names the record", () => {
  const s = scratch();
  try {
    const r = spawnSync("sh", [WORKER, "nope"], { encoding: "utf8", env: { ...process.env, CLOCK_HOME: s.home } });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /the run record is missing at .*nope\.txt/);
  } finally { s.done(); }
});

test("a REQUEST that disagrees with its record is a fault, not a silent choice", () => {
  const s = scratch();
  try {
    mkdirSync(join(s.home, "runs"), { recursive: true });
    writeFileSync(join(s.home, "runs", "x.txt"), "run: x\nentry: x\nworkflow: adw-ledger-drain\nREQUEST: something-else — do it\n");
    const r = spawnSync("sh", [WORKER, "x"], { encoding: "utf8", env: { ...process.env, CLOCK_HOME: s.home } });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /names workflow 'adw-ledger-drain' but its REQUEST names 'something-else'/);
  } finally { s.done(); }
});

test("the worker writes nothing outside its own home", async () => {
  const s = scratch();
  try {
    plantedDesk(s.desk);
    tick(s.home, s.desk);
    await settled(s.home);
    // A SUBSET, not an exact listing: `run.active` is released when the run ends, and the run may still be
    // holding it when the outcome lands. An exact listing made this test a coin flip on load — the same
    // defect the gates are meant to catch, and not one to leave in the suite.
    const allowed = new Set(["runs", "work", "skips.log", "run.active"]);
    const unexpected = readdirSync(s.home).filter((f) => !allowed.has(f));
    assert.deepEqual(unexpected, [], "the worker wrote something outside its own home");
    // the desk root gained nothing but the fixture it started with: reading is not writing
    assert.deepEqual(readdirSync(join(s.desk, "projects")), ["garden-shed"]);
    assert.deepEqual(readdirSync(join(s.desk, "projects", "garden-shed")), ["log.jsonl"]);
  } finally { s.done(); }
});
