/**
 * Round 36 — the round queue, unit. The gate (`dpi-work/orchestrator/round36/gate.sh`) drives the same path
 * against the real repo; this file pins the facts in the repo so a regression between gate runs fails loudly,
 * and it drives the whole cycle in a temp directory rather than writing into the tree it is testing.
 *
 * Fail-first: on `6f92c88` there is no `rounds.yaml` and no `adw-round-cycle`, so every case fails.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..", "..");
const ADW = join(SRC, "clock", "adws", "adw-round-cycle.sh");
const WORKFLOW = join(SRC, "worker", "workflows", "adw-round-cycle.sh");
const TEMPLATE = join(SRC, "templates", "WO");

const QUEUE = (entries: { id: string; task: string; gate?: string; state: string }[]) =>
  "rounds:\n" +
  entries.map((e) => `  - id: ${e.id}\n    task: ${e.task}\n    gate: ${e.gate ?? `orchestrator/${e.id}/gate.sh`}\n    state: ${e.state}\n`).join("\n");

function scratch(entries = [
  { id: "round97", task: "The first queued round — its task lands in the WO verbatim, / & . and all.", state: "queued" },
  { id: "round98", task: "The second queued round.", state: "queued" },
  { id: "round96", task: "A round that needed a person.", state: "needs-human" },
]) {
  const home = mkdtempSync(join(tmpdir(), "cycle-home-"));
  const root = mkdtempSync(join(tmpdir(), "cycle-root-"));
  const file = join(root, "rounds.yaml");
  writeFileSync(file, QUEUE(entries));
  const env = { ...process.env, CLOCK_HOME: home, ROUNDS_FILE: file, ROUND_TEMPLATE: TEMPLATE, ROUNDS_ROOT: join(root, "orchestrator") };
  return { home, root, file, env, done: () => { rmSync(home, { recursive: true, force: true }); rmSync(root, { recursive: true, force: true }); } };
}

const plan = (env: NodeJS.ProcessEnv) => spawnSync("sh", [ADW, "plan"], { encoding: "utf8", env });
const run = (env: NodeJS.ProcessEnv, id: string) => {
  const record = join(env.CLOCK_HOME as string, "runs", `${id}.txt`);
  return spawnSync("sh", [ADW, "run", id, record], { encoding: "utf8", env });
};
const stateOf = (file: string, id: string) => {
  const m = readFileSync(file, "utf8").match(new RegExp(`- id: ${id}\\n(?:.*\\n)*?\\s*state: (\\S+)`));
  return m ? m[1] : "";
};

test("Q1: the queue is a flat list of entries, and every entry carries its fields", () => {
  const s = scratch();
  try {
    const text = readFileSync(s.file, "utf8");
    assert.equal((text.match(/^  - id: /gm) || []).length, 3);
    for (const f of ["task", "gate", "state"]) assert.match(text, new RegExp(`^\\s+${f}: `, "m"));
    assert.match(readFileSync(join(SRC, "rounds.yaml"), "utf8"), /^rounds:$/m);
  } finally { s.done(); }
});

test("Q2: plan takes the FIRST queued round, and never a needs-human one", () => {
  const s = scratch();
  try {
    const out = plan(s.env);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /^REQUEST: adw-round-cycle — round round97: /);
    assert.doesNotMatch(out.stdout, /round96/, "a needs-human round was picked up again");
  } finally { s.done(); }
});

test("Q2: with nothing queued, the run says so instead of inventing work", () => {
  const s = scratch([{ id: "round96", task: "Needed a person.", state: "needs-human" }]);
  try {
    const out = plan(s.env);
    assert.match(out.stdout, /no queued round/);
    assert.doesNotMatch(out.stdout, /round96: /);
  } finally { s.done(); }
});

test("Q3 + Q4: run scaffolds the round from the template and moves the state off queued", () => {
  const s = scratch();
  try {
    const r = run(s.env, "round97");
    assert.equal(r.status, 0, r.stderr);
    const rd = join(s.root, "orchestrator", "round97");
    for (const f of ["WO.md", "gate.sh", "verify.sh"]) assert.ok(existsSync(join(rd, f)), `the scaffold is missing ${f}`);
    // the template's gate is copied faithfully, not paraphrased
    assert.equal(readFileSync(join(rd, "gate.sh"), "utf8"), readFileSync(join(TEMPLATE, "gate.sh"), "utf8"));
    // the WO carries the task verbatim, punctuation and all
    const task = "The first queued round — its task lands in the WO verbatim, / & . and all.";
    assert.ok(readFileSync(join(rd, "WO.md"), "utf8").includes(task), "the WO does not carry the task");
    assert.equal(stateOf(s.file, "round97"), "building");
    assert.equal(stateOf(s.file, "round98"), "queued", "a later round was moved too");
    assert.match(r.stdout, /^receipt: started round round97/m);
  } finally { s.done(); }
});

test("Q5: the full tick — a queued round starts itself, and the next tick takes the NEXT one", () => {
  const s = scratch();
  try {
    run(s.env, "round97");
    const second = plan(s.env);
    assert.match(second.stdout, /round round98:/, "the queue did not move on");
  } finally { s.done(); }
});

test("the queue never restarts a round that stopped for a person", () => {
  const s = scratch();
  try {
    run(s.env, "round97");
    run(s.env, "round98");
    const third = plan(s.env);
    assert.match(third.stdout, /no queued round/);
    assert.equal(stateOf(s.file, "round96"), "needs-human");
  } finally { s.done(); }
});

test("a round is never scaffolded over: the gate it would replace is the one measuring it", () => {
  const s = scratch();
  try {
    const rd = join(s.root, "orchestrator", "round97");
    mkdirSync(rd, { recursive: true });
    writeFileSync(join(rd, "gate.sh"), "# this round's own gate\n");
    const r = run(s.env, "round97");
    assert.notEqual(r.status, 0, "it scaffolded over an existing round");
    // the workflow's own sentence is on stdout (the worker captures it and wraps the failure on stderr);
    // both are the run's, and a reader gets them together
    assert.match(r.stdout + r.stderr, /already exists — a round is never scaffolded over/);
    assert.equal(readFileSync(join(rd, "gate.sh"), "utf8"), "# this round's own gate\n", "the round's gate was replaced");
    assert.equal(stateOf(s.file, "round97"), "queued", "the state moved on a refusal");
  } finally { s.done(); }
});

test("the queue starts a round and stops: it rules on nothing", () => {
  const s = scratch();
  try {
    const r = run(s.env, "round97");
    assert.equal(stateOf(s.file, "round97"), "building", "it moved further than starting");
    assert.match(r.stdout + r.stderr, /the round is started, not ruled on/);
    // no approval, no push, no send anywhere in the cycle's own source
    for (const f of [ADW, WORKFLOW]) {
      const src = readFileSync(f, "utf8");
      assert.doesNotMatch(src, /^\s*(git|gh|curl|ssh|scp|rsync)\s/m, `${f} acts on the world`);
    }
  } finally { s.done(); }
});

test("a task with shell metacharacters lands in the WO unchanged", () => {
  const s = scratch([{ id: "round99", task: "Fix a/b & <angle> — 'quoted' \"double\" $VAR `cmd`", state: "queued" }]);
  try {
    const r = run(s.env, "round99");
    assert.equal(r.status, 0, r.stderr);
    const wo = readFileSync(join(s.root, "orchestrator", "round99", "WO.md"), "utf8");
    assert.ok(wo.includes("Fix a/b & <angle> — 'quoted' \"double\" $VAR `cmd`"), "the task was mangled by the fill");
  } finally { s.done(); }
});
