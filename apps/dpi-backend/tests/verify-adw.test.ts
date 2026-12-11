/**
 * Round 39 — the verify ADW, unit. The gate (`dpi-work/orchestrator/round39/gate.sh`) drives the same path
 * against the real repos; this file pins the facts in a small temp world so a regression between gate runs
 * fails loudly, and so the ADW can be driven without cloning the real repo every time.
 *
 * Fail-first: on `9c9a5c4` there is no `verify/`, so every case here fails on the missing script.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..", "..");
const VERIFY = join(SRC, "verify", "run.sh");

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

/** A tiny BUILD repo with one commit, a WORK dir holding a round's gate, and a queue naming it. */
function world(gateBody: string) {
  const root = mkdtempSync(join(tmpdir(), "verify-world-"));
  const build = join(root, "build");
  const work = join(root, "work");
  const roundDir = join(work, "orchestrator", "round99");
  mkdirSync(roundDir, { recursive: true });
  mkdirSync(build, { recursive: true });
  writeFileSync(join(roundDir, "gate.sh"), gateBody);
  const queue = join(root, "rounds.yaml");
  writeFileSync(queue, "rounds:\n  - id: round99\n    task: A round.\n    gate: orchestrator/round99/gate.sh\n    state: queued\n");
  git(build, "init", "-q");
  git(build, "config", "user.email", "t@t");
  git(build, "config", "user.name", "t");
  writeFileSync(join(build, "PRODUCT.md"), "the product\n");
  git(build, "add", "-A");
  git(build, "commit", "-q", "-m", "the build");
  const commit = git(build, "rev-parse", "--short", "HEAD");
  return { root, build, work, queue, commit, roundDir, done: () => rmSync(root, { recursive: true, force: true }) };
}

/** A gate that records the tree it was pointed at, then reports the rows it was told to. */
const gate = (rows: string, rc: number, sawPath: string) => `#!/bin/sh
echo "$1" > "${sawPath}"
mkdir -p "\${SB:-/tmp/none}"
printf 'row\\tverdict\\tcommand\\tobserved\\twhy\\n${rows}' > "\${SB:-/tmp/none}/rows.tsv"
exit ${rc}
`;

function verify(w: ReturnType<typeof world>, saw: string, verifyRoot: string) {
  const r = spawnSync("sh", [VERIFY, "round99", w.commit], {
    encoding: "utf8",
    env: { ...process.env, BUILD_REPO: w.build, WORK_REPO: w.work, ROUNDS_FILE: w.queue, VERIFY_ROOT: verifyRoot, SAW: saw },
  });
  const receipts = existsSync(verifyRoot) ? readdirSync(verifyRoot).filter((f) => f.endsWith(".md")) : [];
  const text = receipts.length ? readFileSync(join(verifyRoot, receipts[0]), "utf8") : "";
  return { r, text, receipt: receipts[0] ?? "" };
}

const field = (text: string, name: string) => (text.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "m")) || [])[1] ?? "";
const RED_ROWS = "R1\\tFAIL\\tsh gate.sh\\tno\\tthe thing is not there\\n";
const GREEN_ROWS = "R1\\tPASS\\tsh gate.sh\\tyes\\tthe thing is there\\n";

test("V1: it clones the commit fresh, and the receipt says so", () => {
  const w = world(gate(RED_ROWS, 1, join(tmpdir(), "saw1.txt")));
  const vroot = mkdtempSync(join(tmpdir(), "verify-root-"));
  try {
    const { r, text } = verify(w, join(tmpdir(), "saw1.txt"), vroot);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(field(text, "commit"), w.commit);
    assert.equal(field(text, "clone_head"), w.commit);
    assert.equal(field(text, "clone_tree"), "clean");
  } finally { w.done(); rmSync(vroot, { recursive: true, force: true }); }
});

test("V1: the gate is pointed at the CLONE, never at the builder's tree", () => {
  const saw = join(tmpdir(), `saw-${process.pid}.txt`);
  const w = world(gate(RED_ROWS, 1, saw));
  const vroot = mkdtempSync(join(tmpdir(), "verify-root-"));
  try {
    verify(w, saw, vroot);
    const pointedAt = readFileSync(saw, "utf8").trim();
    assert.notEqual(pointedAt, w.build, "the gate was pointed at the builder's tree");
    assert.ok(pointedAt.startsWith(tmpdir()), `the gate was not pointed at a temp clone: ${pointedAt}`);
    assert.equal(git(pointedAt, "rev-parse", "--short", "HEAD"), w.commit, "the clone is not at the commit");
  } finally { w.done(); rmSync(vroot, { recursive: true, force: true }); }
});

test("V3: the receipt carries commit, gate, verdict and rows", () => {
  const w = world(gate(RED_ROWS, 1, join(tmpdir(), "saw3.txt")));
  const vroot = mkdtempSync(join(tmpdir(), "verify-root-"));
  try {
    const { text, receipt } = verify(w, join(tmpdir(), "saw3.txt"), vroot);
    assert.match(receipt, new RegExp(`^round99-${w.commit}\\.md$`));
    assert.equal(field(text, "round"), "round99");
    assert.equal(field(text, "gate"), "orchestrator/round99/gate.sh");
    assert.match(field(text, "gate_sha256"), /^[0-9a-f]{64}$/);
    assert.match(field(text, "rows"), /^1 \(0 passed, 1 failed/);
  } finally { w.done(); rmSync(vroot, { recursive: true, force: true }); }
});

test("V4: a RED gate is recorded, not swallowed — and it does not stop the run", () => {
  const w = world(gate(RED_ROWS, 1, join(tmpdir(), "saw4.txt")));
  const vroot = mkdtempSync(join(tmpdir(), "verify-root-"));
  try {
    const { r, text } = verify(w, join(tmpdir(), "saw4.txt"), vroot);
    assert.equal(r.status, 0, "a RED gate stopped the verify");
    assert.equal(field(text, "verdict"), "RED");
    assert.equal(field(text, "gate_exit"), "1");
    assert.match(text, /R1\tFAIL/, "the failing row is not in the receipt");
  } finally { w.done(); rmSync(vroot, { recursive: true, force: true }); }
});

test("V5: the true case — a GREEN gate is GREEN, and the run still exits 0", () => {
  const w = world(gate(GREEN_ROWS, 0, join(tmpdir(), "saw5.txt")));
  const vroot = mkdtempSync(join(tmpdir(), "verify-root-"));
  try {
    const { r, text } = verify(w, join(tmpdir(), "saw5.txt"), vroot);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(field(text, "verdict"), "GREEN");
    assert.equal(field(text, "gate_exit"), "0");
  } finally { w.done(); rmSync(vroot, { recursive: true, force: true }); }
});

test("a gate that produced no rows is needs-human, not RED: the harness failed, not the round", () => {
  const w = world("#!/bin/sh\nexit 7\n");
  const vroot = mkdtempSync(join(tmpdir(), "verify-root-"));
  try {
    const { r, text } = verify(w, join(tmpdir(), "saw6.txt"), vroot);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(field(text, "verdict"), "needs-human");
    assert.match(field(text, "rows"), /^0 /);
  } finally { w.done(); rmSync(vroot, { recursive: true, force: true }); }
});

test("it verifies and does not act: the work repo and the build repo are left exactly as they were", () => {
  const w = world(gate(RED_ROWS, 1, join(tmpdir(), "saw7.txt")));
  const vroot = mkdtempSync(join(tmpdir(), "verify-root-"));
  try {
    const before = readFileSync(w.queue, "utf8") + readFileSync(join(w.roundDir, "gate.sh"), "utf8");
    verify(w, join(tmpdir(), "saw7.txt"), vroot);
    assert.equal(readFileSync(w.queue, "utf8") + readFileSync(join(w.roundDir, "gate.sh"), "utf8"), before, "the work repo was written to");
    assert.equal(git(w.build, "status", "--porcelain"), "", "the build repo was written to");
    // and the ADW's own source acts on nothing outside its own receipt
    const src = readFileSync(VERIFY, "utf8");
    assert.doesNotMatch(src, /^\s*(gh|curl|ssh|scp|rsync)\s/m, "the verify acts on the world");
  } finally { w.done(); rmSync(vroot, { recursive: true, force: true }); }
});

test("a round with no gate is a loud fault, not a silent pass", () => {
  const w = world(gate(RED_ROWS, 1, join(tmpdir(), "saw8.txt")));
  const vroot = mkdtempSync(join(tmpdir(), "verify-root-"));
  try {
    writeFileSync(w.queue, "rounds:\n  - id: round99\n    task: A round.\n    gate: orchestrator/round99/missing.sh\n    state: queued\n");
    const r = spawnSync("sh", [VERIFY, "round99", w.commit], {
      encoding: "utf8",
      env: { ...process.env, BUILD_REPO: w.build, WORK_REPO: w.work, ROUNDS_FILE: w.queue, VERIFY_ROOT: vroot },
    });
    assert.notEqual(r.status, 0, "a missing gate was accepted");
    assert.match(r.stderr, /it is not at/);
  } finally { w.done(); rmSync(vroot, { recursive: true, force: true }); }
});
