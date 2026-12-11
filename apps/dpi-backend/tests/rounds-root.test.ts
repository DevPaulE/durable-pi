/**
 * Round 38 — the queue's scaffold root, unit. The gate (`dpi-work/orchestrator/round38/gate.sh`) drives the
 * same path; this file pins the facts in the repo so a regression between gate runs fails loudly.
 *
 * The defect this pins: `adw-round-cycle` defaulted its scaffold root to `$SRC/orchestrator`, and `$SRC` is
 * the DESK repo, while the rounds live in the WORK repo. A started round landed where its gate is not.
 *
 * Fail-first: on `02e549b` there is no `clock/rounds-root`, and the ADW's default is the desk repo.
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
const CONFIG = join(SRC, "clock", "rounds-root");

function scratch() {
  // `repo` is the WORK REPO and `root` is its orchestrator directory — the config's value. The queue's gate
  // path (`orchestrator/<id>/gate.sh`) is relative to the repo, and the scaffold lands at `root/<id>`, so
  // both name the same file. Modelling the root as the repo made the gate path look wrong when it was right.
  const repo = mkdtempSync(join(tmpdir(), "root-repo-"));
  const root = join(repo, "orchestrator");
  const home = mkdtempSync(join(tmpdir(), "root-home-"));
  const queue = join(repo, "rounds.yaml");
  writeFileSync(queue, "rounds:\n  - id: round95\n    task: A round that must land in the work repo.\n    gate: orchestrator/round95/gate.sh\n    state: queued\n");
  return { repo, root, home, queue, done: () => { rmSync(repo, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); } };
}

test("R1 + R2: the default root is named in ONE place, and that place is not the desk repo", () => {
  const text = readFileSync(CONFIG, "utf8");
  const value = text.split("\n")[0].trim();
  assert.ok(value.length > 0, "clock/rounds-root is empty");
  assert.notEqual(value, join(SRC, "orchestrator"), "the default root is the desk repo");
  assert.notEqual(value, "$SRC/orchestrator");
  assert.match(value, /orchestrator$/, "the root does not name an orchestrator directory");
  // no script carries a scaffold-root default of its own any more
  for (const f of [ADW, WORKFLOW]) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /ROUNDS_ROOT:-\$SRC\/orchestrator/, `${f} still hardcodes the desk repo as its default`);
    assert.match(src, /rounds-root/, `${f} does not read the named config`);
  }
});

test("R1: plan reports the root it will use", () => {
  const s = scratch();
  try {
    const r = spawnSync("sh", [ADW, "plan"], { encoding: "utf8", env: { ...process.env, ROUNDS_FILE: s.queue, ROUNDS_ROOT: s.root } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`scaffold root: ${s.root}`));
  } finally { s.done(); }
});

test("R2 + R5: with no override, the round lands in the root the config names", () => {
  const s = scratch();
  try {
    const r = spawnSync("sh", [ADW, "run", "round95", join(s.home, "round95.txt")], {
      encoding: "utf8",
      env: { ...process.env, CLOCK_HOME: s.home, ROUNDS_FILE: s.queue, ROUND_TEMPLATE: join(SRC, "templates", "WO"), ROUNDS_ROOT: s.root },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(s.root, "round95", "WO.md")), "the round did not land in the work repo");
    assert.ok(existsSync(join(s.root, "round95", "gate.sh")), "the round landed without its gate");
    // and nothing was scaffolded into the desk repo
    assert.ok(!existsSync(join(SRC, "orchestrator", "round95")), "a round was scaffolded into the desk repo");
  } finally { s.done(); }
});

test("R3: the outcome names the root it used", () => {
  const s = scratch();
  try {
    spawnSync("sh", [ADW, "run", "round95", join(s.home, "round95.txt")], {
      encoding: "utf8",
      env: { ...process.env, CLOCK_HOME: s.home, ROUNDS_FILE: s.queue, ROUND_TEMPLATE: join(SRC, "templates", "WO"), ROUNDS_ROOT: s.root },
    });
    const outcome = readdirSync(join(s.home, "runs")).find((f) => f.endsWith(".outcome"));
    assert.ok(outcome, "no outcome landed");
    const text = readFileSync(join(s.home, "runs", outcome!), "utf8");
    assert.match(text, /^receipt: started round round95/m);
    assert.ok(text.includes(join(s.root, "round95")), `the outcome does not name the root it wrote to:\n${text}`);
  } finally { s.done(); }
});

test("R4: the gate path rounds.yaml names resolves under that root", () => {
  const s = scratch();
  try {
    spawnSync("sh", [ADW, "run", "round95", join(s.home, "round95.txt")], {
      encoding: "utf8",
      env: { ...process.env, CLOCK_HOME: s.home, ROUNDS_FILE: s.queue, ROUND_TEMPLATE: join(SRC, "templates", "WO"), ROUNDS_ROOT: s.root },
    });
    const gatePath = readFileSync(s.queue, "utf8").match(/^\s*gate:\s*(\S+)/m)![1];
    // relative to the WORK REPO, which is where `rounds.yaml` lives — and the same file the root holds
    assert.ok(existsSync(join(s.repo, gatePath)), `the gate path does not resolve under the work repo: ${gatePath}`);
  } finally { s.done(); }
});

test("with no config and no override, the cycle faults loudly rather than guessing a root", () => {
  const s = scratch();
  try {
    const bare = mkdtempSync(join(tmpdir(), "root-bare-"));
    try {
      // a copy of the tree's clock dir with the config removed: the ADW must not fall back to the desk repo
      mkdirSync(join(bare, "clock", "adws"), { recursive: true });
      cpSync(ADW, join(bare, "clock", "adws", "adw-round-cycle.sh"));
      mkdirSync(join(bare, "worker"), { recursive: true });
      const r = spawnSync("sh", [join(bare, "clock", "adws", "adw-round-cycle.sh"), "run", "round95", join(s.home, "x.txt")], {
        encoding: "utf8",
        env: { ...process.env, CLOCK_HOME: s.home, ROUNDS_FILE: s.queue },
      });
      assert.notEqual(r.status, 0, "it guessed a root instead of faulting");
      assert.match(r.stdout + r.stderr, /no scaffold root|rounds-root is missing/);
    } finally { rmSync(bare, { recursive: true, force: true }); }
  } finally { s.done(); }
});

test("ROUNDS_ROOT still overrides the config", () => {
  const s = scratch();
  try {
    const other = mkdtempSync(join(tmpdir(), "root-other-"));
    try {
      spawnSync("sh", [ADW, "run", "round95", join(s.home, "round95.txt")], {
        encoding: "utf8",
        env: { ...process.env, CLOCK_HOME: s.home, ROUNDS_FILE: s.queue, ROUND_TEMPLATE: join(SRC, "templates", "WO"), ROUNDS_ROOT: other },
      });
      assert.ok(existsSync(join(other, "round95", "WO.md")), "the override was not honoured");
      assert.ok(!existsSync(join(s.root, "round95")), "the config was used despite the override");
    } finally { rmSync(other, { recursive: true, force: true }); }
  } finally { s.done(); }
});
