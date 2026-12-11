/**
 * Round 37 — the specify ADW, unit. The gate (`dpi-work/orchestrator/round37/gate.sh`) drives the same path;
 * this file pins the facts in the repo so a regression between gate runs fails loudly, and drives the whole
 * step in a temp directory rather than writing into the tree it is testing.
 *
 * Fail-first: on `6106084` there is no `specify/`, so every case here fails on the missing script.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..", "..");
const SPECIFY = join(SRC, "specify", "run.sh");
const TASK = "Record a decision when the phone rings and the person is out.";

function scratch() {
  const root = mkdtempSync(join(tmpdir(), "specify-root-"));
  return { root, done: () => rmSync(root, { recursive: true, force: true }) };
}

function specify(root: string, id: string, task = TASK) {
  const r = spawnSync("sh", [SPECIFY, id, task], { encoding: "utf8", env: { ...process.env, SPECIFY_ROOT: root } });
  const dir = join(root, "orchestrator", id);
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
  return { r, dir, wo: read("WO.md"), gate: read("gate.sh") };
}

/** A named field at column 0, first match — the same rule the gate reads by. */
const field = (text: string, name: string) =>
  (text.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "m")) || [])[1] ?? "";

test("S1: the produced WO's claim is the task, on the line after the heading", () => {
  const s = scratch();
  try {
    const { wo } = specify(s.root, "round90");
    const lines = wo.split("\n");
    const i = lines.findIndex((l) => l === "## The claim");
    assert.ok(i >= 0, "no claim heading");
    assert.equal(lines[i + 1].trim(), TASK, "the claim is not the task, or not on the next line");
  } finally { s.done(); }
});

test("S2: the row set carries the fields, at least two rows", () => {
  const s = scratch();
  try {
    const { wo } = specify(s.root, "round90");
    const rows = wo.split("\n").filter((l) => /^\| [A-Z][0-9]/.test(l));
    assert.ok(rows.length >= 2, `only ${rows.length} rows`);
    for (const row of rows) {
      assert.ok(row.split("|").length >= 5, `a row lacks a field: ${row}`);
    }
  } finally { s.done(); }
});

test("S3: the produced gate is red-first — RED at the base", () => {
  const s = scratch();
  try {
    const { gate, dir } = specify(s.root, "round90");
    assert.ok(gate.length > 0, "no gate produced");
    const run = spawnSync("sh", [join(dir, "gate.sh"), SRC], { encoding: "utf8", env: { ...process.env, GATE_RES: join(dir, "rows.tsv") } });
    assert.notEqual(run.status, 0, "the produced gate is GREEN at the base — it is not red-first");
  } finally { s.done(); }
});

test("S3: the produced gate goes GREEN when a person signs — and only then", () => {
  const s = scratch();
  try {
    const { dir, wo } = specify(s.root, "round90");
    const runGate = () => spawnSync("sh", [join(dir, "gate.sh"), SRC], { encoding: "utf8", env: { ...process.env, GATE_RES: join(dir, "rows.tsv") } });
    assert.notEqual(runGate().status, 0, "unsigned, and the gate was GREEN");
    // the person's act, and nothing else, is what moves it
    writeFileSync(join(dir, "WO.md"), wo.replace(/^status: PROPOSED$/m, "status: RULED"));
    const signed = runGate();
    assert.equal(signed.status, 0, `signed, and the gate is still RED:\n${signed.stdout}`);
  } finally { s.done(); }
});

test("S4: the status is PROPOSED — the ADW does not sign", () => {
  const s = scratch();
  try {
    const { wo, r } = specify(s.root, "round90");
    assert.equal(field(wo, "status"), "PROPOSED");
    assert.match(r.stdout, /^receipt: /m);
    assert.match(r.stdout, /does not sign/);
    // no status a machine may not write appears anywhere in the step's own source
    const src = readFileSync(SPECIFY, "utf8");
    assert.doesNotMatch(src, /status: RULED/, "the ADW writes RULED");
  } finally { s.done(); }
});

test("S5: a queue task becomes a proposed round, with the verifier beside it", () => {
  const s = scratch();
  try {
    const { dir, wo, gate, r } = specify(s.root, "round90");
    assert.equal(r.status, 0, r.stderr);
    assert.ok(wo.length > 0 && gate.length > 0);
    assert.ok(existsSync(join(dir, "verify.sh")), "no verifier beside the round");
    assert.equal(field(wo, "round"), "round90");
    assert.equal(field(wo, "task"), TASK);
  } finally { s.done(); }
});

test("the ADW reads the task from the queue when it is not given one", () => {
  const s = scratch();
  try {
    const queue = join(s.root, "rounds.yaml");
    writeFileSync(queue, `rounds:\n  - id: round91\n    task: ${TASK}\n    gate: orchestrator/round91/gate.sh\n    state: queued\n`);
    const r = spawnSync("sh", [SPECIFY, "round91"], { encoding: "utf8", env: { ...process.env, SPECIFY_ROOT: s.root, ROUNDS_FILE: queue } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(field(readFileSync(join(s.root, "orchestrator", "round91", "WO.md"), "utf8"), "task"), TASK);
  } finally { s.done(); }
});

test("a signed round is never re-specified over", () => {
  const s = scratch();
  try {
    specify(s.root, "round90");
    const wo = join(s.root, "orchestrator", "round90", "WO.md");
    writeFileSync(wo, readFileSync(wo, "utf8").replace(/^status: PROPOSED$/m, "status: RULED"));
    const again = spawnSync("sh", [SPECIFY, "round90", "Something else entirely."], { encoding: "utf8", env: { ...process.env, SPECIFY_ROOT: s.root } });
    assert.notEqual(again.status, 0, "it overwrote a signed row set");
    assert.match(again.stderr, /a signed round is not re-specified/);
    assert.match(readFileSync(wo, "utf8"), /^status: RULED$/m, "the signed status was overwritten");
  } finally { s.done(); }
});

test("the step proposes and does not act: no push, no send, no spend, no queue move", () => {
  const s = scratch();
  try {
    const queue = join(s.root, "rounds.yaml");
    writeFileSync(queue, `rounds:\n  - id: round90\n    task: ${TASK}\n    gate: orchestrator/round90/gate.sh\n    state: queued\n`);
    const before = readFileSync(queue, "utf8");
    specify(s.root, "round90");
    assert.equal(readFileSync(queue, "utf8"), before, "the queue was moved");
    const src = readFileSync(SPECIFY, "utf8");
    assert.doesNotMatch(src, /^\s*(git|gh|curl|ssh|scp|rsync)\s/m, "the specify step acts on the world");
  } finally { s.done(); }
});

test("a task with shell metacharacters lands in the WO unchanged", () => {
  const s = scratch();
  try {
    const nasty = "Fix a/b & <angle> — 'quoted' \"double\" $VAR `cmd`";
    const { wo } = specify(s.root, "round92", nasty);
    assert.ok(wo.includes(nasty), "the task was mangled");
    assert.equal(field(wo, "task"), nasty);
  } finally { s.done(); }
});
