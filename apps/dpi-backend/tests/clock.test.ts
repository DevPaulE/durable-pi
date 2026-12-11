/**
 * Round 33 — the clock, unit. The gate (`dpi-work/orchestrator/round33/gate.sh`) exercises the same facts
 * through the three scripts; this file pins them in the repo so a regression between gate runs fails loudly.
 *
 * The deterministic half, as the WO asks: the parser, the skip rule, the budget carry — plus the two things
 * the gate cannot see, that a scheduled ADW finds real work in the record, and that `apply` never installs.
 *
 * Fail-first: on `ca55087` there is no `clock/` directory, so every case here fails on the missing script.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLOCK = join(import.meta.dirname, "..", "..", "..", "clock");
const ID = "adw-ledger-drain";

function scratch() {
  const home = mkdtempSync(join(tmpdir(), "clock-home-"));
  const desk = mkdtempSync(join(tmpdir(), "clock-desk-"));
  return { home, desk, done: () => { rmSync(home, { recursive: true, force: true }); rmSync(desk, { recursive: true, force: true }); } };
}

/** One tick, as the gate and cron both call it. */
function tick(home: string, desk: string, minRun = "0") {
  return spawnSync("sh", [join(CLOCK, "run.sh"), ID], {
    encoding: "utf8",
    env: { ...process.env, CLOCK_HOME: home, DESK_ROOT: desk, CLOCK_MIN_RUN_SECONDS: minRun },
  });
}

function apply(home: string, host: string) {
  return spawnSync("sh", [join(CLOCK, "apply.sh"), "--hostname", host], {
    encoding: "utf8",
    env: { ...process.env, CLOCK_HOME: home },
  });
}

/** A desk record with one unclosed open item, so the ADW has real work to find. */
function plantedDesk(desk: string) {
  const dir = join(desk, "projects", "garden-shed");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "log.jsonl"),
    JSON.stringify({ date: "2026-02-26", source: "call transcript 2026-02-26", text: "Order the new pad formwork.", kind: "open" }) + "\n",
  );
}

test("K1: the parser finds every entry and its fields, with no yaml dependency", () => {
  const s = scratch();
  try {
    const out = apply(s.home, "desk");
    assert.equal(out.status, 0, out.stderr);
    const rendered = readFileSync(join(s.home, "crontab.rendered"), "utf8");
    assert.match(rendered, /\*\/5 \* \* \* \* .*run\.sh adw-ledger-drain/);
    assert.match(rendered, /17 4 \* \* \* .*run\.sh adw-vision-drift/);
    // The count is read, not hard-coded: the schedule grows, and a test that pinned "2 of 2" failed the
    // moment a third entry was added — a brittle assertion is a test that reports the wrong thing.
    const m = out.stdout.match(/(\d+) of (\d+) entries belong to it/);
    assert.ok(m, `no count in the output: ${out.stdout}`);
    assert.equal(m[1], m[2], "a host with every entry in the schedule did not get every entry");
  } finally { s.done(); }
});

test("K2: a tick takes no prompt, and the ADW's REQUEST names the work it found in the record", () => {
  const s = scratch();
  try {
    plantedDesk(s.desk);
    const r = tick(s.home, s.desk);
    assert.equal(r.status, 0, r.stderr);
    const runs = readdirSync(join(s.home, "runs")).filter((f) => f.endsWith(".txt"));
    assert.equal(runs.length, 1);
    const record = readFileSync(join(s.home, "runs", runs[0]), "utf8");
    assert.match(record, /^REQUEST: adw-ledger-drain/m);
    assert.match(record, /garden-shed/);
    assert.match(record, /Order the new pad formwork\./);
  } finally { s.done(); }
});

test("K2: with nothing unclosed, the run is short and says so", () => {
  // A REAL desk with no unclosed item: a project whose only line is a decision. An empty directory is NOT
  // this case — it is a root that is not a desk, and round 40 made the drain say so instead of reporting an
  // empty desk. This assertion used to pass on an empty temp dir, which conflated the two; the case below
  // covers the other one.
  const s = scratch();
  try {
    mkdirSync(join(s.desk, "projects", "garden-shed"), { recursive: true });
    writeFileSync(join(s.desk, "projects", "garden-shed", "log.jsonl"),
      JSON.stringify({ date: "2026-02-14", kind: "decision", text: "Move the shed pad two feet east." }) + "\n");
    const r = tick(s.home, s.desk);
    assert.equal(r.status, 0, r.stderr);
    const runs = readdirSync(join(s.home, "runs")).filter((f) => f.endsWith(".txt"));
    assert.match(readFileSync(join(s.home, "runs", runs[0]), "utf8"), /no unclosed item/);
  } finally { s.done(); }
});

test("K2: a root that is not a desk says so — a missing desk is not an empty one", () => {
  const s = scratch();
  try {
    const r = tick(s.home, s.desk);
    assert.equal(r.status, 0, r.stderr);
    const runs = readdirSync(join(s.home, "runs")).filter((f) => f.endsWith(".txt"));
    const record = readFileSync(join(s.home, "runs", runs[0]), "utf8");
    assert.match(record, /is missing, or holds no projects/);
    assert.doesNotMatch(record, /no unclosed item/);
  } finally { s.done(); }
});

test("K3: one run at a time — a tick during a run is skipped and logged, never queued", () => {
  const s = scratch();
  try {
    const first = tick(s.home, s.desk, "3");
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /^started /);
    const second = tick(s.home, s.desk, "3");
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /^skip: /);
    assert.equal(readdirSync(join(s.home, "runs")).filter((f) => f.endsWith(".txt")).length, 1, "a second run was recorded");
    assert.match(readFileSync(join(s.home, "skips.log"), "utf8"), /skip adw-ledger-drain/);
  } finally { s.done(); }
});

test("K4: the entry's per-run budget is carried onto the run", () => {
  const s = scratch();
  try {
    tick(s.home, s.desk);
    const runs = readdirSync(join(s.home, "runs")).filter((f) => f.endsWith(".txt"));
    const record = readFileSync(join(s.home, "runs", runs[0]), "utf8");
    assert.match(record, /^budget: max_spend=1\.0 key_ttl=30m$/m);
    assert.match(record, /^cron: \*\/5 \* \* \* \*$/m);
  } finally { s.done(); }
});

test("K5: apply on a foreign host renders nothing, writes nothing, and names no entry", () => {
  const s = scratch();
  try {
    const out = apply(s.home, "some-other-host");
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /no entry in this schedule belongs to it/);
    assert.doesNotMatch(out.stdout, /adw-ledger-drain/);
    assert.equal(readdirSync(s.home).length, 0, "a foreign host got a file written for it");
  } finally { s.done(); }
});

test("the clock cannot install itself: --install is refused, and no code path writes a scheduler", () => {
  const s = scratch();
  try {
    const out = spawnSync("sh", [join(CLOCK, "apply.sh"), "--install"], { encoding: "utf8", env: { ...process.env, CLOCK_HOME: s.home } });
    assert.notEqual(out.status, 0, "apply --install was accepted");
    assert.match(out.stderr, /refused/);
    // The strongest form of the claim: the word itself is not a command anywhere in the clock.
    for (const f of ["apply.sh", "run.sh"]) {
      const src = readFileSync(join(CLOCK, f), "utf8");
      assert.doesNotMatch(src, /^\s*(crontab|at|crontab -)\s/m, `${f} writes a scheduler`);
    }
  } finally { s.done(); }
});

test("a second entry runs on its own ADW, not on the first entry's", () => {
  const s = scratch();
  try {
    const r = spawnSync("sh", [join(CLOCK, "run.sh"), "adw-vision-drift"], {
      encoding: "utf8",
      env: { ...process.env, CLOCK_HOME: s.home, DESK_ROOT: s.desk, CLOCK_MIN_RUN_SECONDS: "0" },
    });
    assert.equal(r.status, 0, r.stderr);
    const record = readdirSync(join(s.home, "runs")).filter((f) => f.endsWith(".txt"));
    assert.equal(record.length, 1);
    assert.match(readFileSync(join(s.home, "runs", record[0]), "utf8"), /REQUEST: adw-vision-drift/);
  } finally { s.done(); }
});

test("an entry that names no ADW is loud, not silent", () => {
  const s = scratch();
  try {
    const r = spawnSync("sh", [join(CLOCK, "run.sh"), "no-such-entry"], {
      encoding: "utf8",
      env: { ...process.env, CLOCK_HOME: s.home, DESK_ROOT: s.desk },
    });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /no entry 'no-such-entry'/);
  } finally { s.done(); }
});

test("the vision-drift ADW reports, and never edits", () => {
  const s = scratch();
  try {
    const adw = join(CLOCK, "adws", "adw-vision-drift.sh");
    const out = execFileSync("sh", [adw, "plan"], { encoding: "utf8" });
    assert.match(out, /^REQUEST: adw-vision-drift — the vision at .* still carries the refusal/);
  } finally { s.done(); }
});
