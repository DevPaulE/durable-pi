/**
 * Round 41 — the model reviewer, unit. The gate (`dpi-work/orchestrator/round41/gate.sh`) drives the same
 * path with the model off; this file pins the deterministic half, and the four claims about the key.
 *
 * Fail-first: on `1f2a4e8` there is no `review/model.sh`, so every case fails on the missing script.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..", "..");
const MODEL = join(SRC, "review", "model.sh");
const VISION = join(SRC, ".pi", "product-vision", "PRODUCT_VISION.md");

// The receipt names NO file: a receipt that names one must name one that is on disk, and a failing gate
// would mask the judgment path this file is here to pin.
const GOOD = "outcome: r1\nentry: adw-ledger-drain\nworkflow: adw-ledger-drain\nworker_rc: 0\nreceipt: claimed garden-shed, line dated 2026-02-14\n";
const BARE = "outcome: r2\nentry: adw-ledger-drain\nworkflow: adw-ledger-drain\nworker_rc: 0\nreceipt: done\n";

function world(outcome: string, id = "r1") {
  const home = mkdtempSync(join(tmpdir(), "mr-home-"));
  const root = mkdtempSync(join(tmpdir(), "mr-root-"));
  mkdirSync(join(home, "runs"), { recursive: true });
  writeFileSync(join(home, "runs", `${id}.outcome`), outcome);
  return { home, root, id, done: () => { rmSync(home, { recursive: true, force: true }); rmSync(root, { recursive: true, force: true }); } };
}

function review(w: ReturnType<typeof world>, env: NodeJS.ProcessEnv = {}) {
  const r = spawnSync("sh", [MODEL, w.id], {
    encoding: "utf8",
    env: { ...process.env, CLOCK_HOME: w.home, REVIEW_ROOT: w.root, REVIEWER_MODEL: "off", ...env },
  });
  const file = join(w.root, `${w.id}.verdict`);
  return { r, text: existsSync(file) ? readFileSync(file, "utf8") : "", file };
}

/** A named field at column 0, first match — the rule the gate reads by. */
const field = (text: string, name: string) => (text.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "m")) || [])[1] ?? "";
const all = (text: string, name: string) => (text.match(new RegExp(`^${name}:.*$`, "gm")) || []).map((l) => l.replace(new RegExp(`^${name}:[ \\t]*`), ""));

test("M1 + M5: a verdict record is written, with the named fields and a verdict", () => {
  const w = world(GOOD);
  try {
    const { r, text, file } = review(w);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(file));
    for (const f of ["review", "outcome", "model", "verdict", "reason", "criteria"]) {
      assert.ok(field(text, f).length > 0, `no ${f}: field`);
    }
    assert.equal(field(text, "model"), "off");
  } finally { w.done(); }
});

test("M2: every taste line a criterion cites is a line the vision actually holds", () => {
  const w = world(GOOD);
  try {
    const { text } = review(w);
    const vision = readFileSync(VISION, "utf8");
    const cites = all(text, "taste");
    assert.ok(cites.length >= 2, "the verdict cites no taste");
    for (const c of cites) assert.ok(vision.includes(c), `cites a line the vision does not hold: ${c}`);
  } finally { w.done(); }
});

test("M3: every criterion is marked gate or judgment, and both kinds are present", () => {
  const w = world(GOOD);
  try {
    const { text } = review(w);
    const kinds = all(text, "kind");
    const criteria = all(text, "criterion");
    assert.ok(criteria.length >= 2, `only ${criteria.length} criteria`);
    assert.equal(kinds.length, criteria.length, "a criterion carries no kind");
    for (const k of kinds) assert.match(k, /^(gate|judgment)$/);
    assert.ok(kinds.includes("gate"), "no fact-checkable criterion");
    assert.ok(kinds.includes("judgment"), "no judgment criterion");
  } finally { w.done(); }
});

test("M4: with the model off, the judgment is NOT guessed — it says so and the verdict is needs-human", () => {
  const w = world(GOOD);
  try {
    const { r, text } = review(w);
    assert.equal(r.status, 0, "the review itself should complete");
    assert.equal(field(text, "verdict"), "needs-human");
    assert.match(field(text, "reason"), /no model configured, judgment not taken/);
    assert.match(r.stdout, /no model configured, judgment not taken/);
    // the judgment criterion carries needs-human, never a guessed pass
    const blocks = text.split(/\n\n+/).filter((b) => b.includes("kind: judgment"));
    assert.equal(blocks.length, 1);
    assert.match(blocks[0], /^verdict: needs-human$/m);
    assert.doesNotMatch(blocks[0], /^verdict: pass$/m);
  } finally { w.done(); }
});

test("M4: with the model off, NO model is called at all — even a broken pi path is never reached", () => {
  const w = world(GOOD);
  try {
    // if the off path shelled out, this would fail loudly instead of degrading
    const { r, text } = review(w, { PI_BIN: "/nonexistent/pi-that-must-not-be-called" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(field(text, "reason"), /judgment not taken/);
  } finally { w.done(); }
});

test("a failing gate is needs-human, and the reason names it", () => {
  const w = world(BARE, "r2");
  try {
    const { text } = review(w);
    assert.equal(field(text, "verdict"), "needs-human");
    assert.match(field(text, "reason"), /receipt-names-the-effect/);
  } finally { w.done(); }
});

test("a missing outcome, and a missing taste, are loud faults — not a silent pass", () => {
  const w = world(GOOD);
  try {
    const noOutcome = spawnSync("sh", [MODEL, "never-ran"], { encoding: "utf8", env: { ...process.env, CLOCK_HOME: w.home, REVIEW_ROOT: w.root, REVIEWER_MODEL: "off" } });
    assert.notEqual(noOutcome.status, 0);
    assert.match(noOutcome.stderr, /no outcome at/);
    const noTaste = spawnSync("sh", [MODEL, w.id], { encoding: "utf8", env: { ...process.env, CLOCK_HOME: w.home, REVIEW_ROOT: w.root, REVIEWER_MODEL: "off", PRODUCT_VISION_FILE: "/nonexistent/vision.md" } });
    assert.notEqual(noTaste.status, 0);
    assert.match(noTaste.stderr, /no taste at/);
  } finally { w.done(); }
});

test("THE KEY NEVER REACHES ARGV OR A TRACE — the four claims, checked in the source and the record", () => {
  const src = readFileSync(MODEL, "utf8");
  // The CODE, with comments stripped: this file's own comments say "no --api-key here", and an assertion that
  // fired on its own documentation would be measuring the wrong thing.
  const code = src.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  // 1. no key is ever passed, and no credential is ever read by this script
  assert.doesNotMatch(code, /--api-key/, "the reviewer passes an API key");
  assert.doesNotMatch(code, /auth\.json|apiKey|API_KEY|Bearer/, "the reviewer reads a credential");
  // 2. no shell trace
  assert.doesNotMatch(code, /^\s*set -x/m, "the reviewer traces its own shell");
  // 3. the prompt is on STDIN: the taste and the outcome are never arguments to the model call
  assert.match(code, /\} \| timeout [0-9]+ "\$PI_BIN" -p/, "the model call does not read its prompt from stdin");
  assert.doesNotMatch(code, /"\$PI_BIN"[^\n]*"\$VISION"/, "the vision is in the model call's argv");
  // 4. the record names the model, never a credential
  const w = world(GOOD);
  try {
    const { text } = review(w);
    assert.doesNotMatch(text, /sk-|Bearer|api[_-]?key|token/i, "the verdict record carries something credential-shaped");
    assert.match(field(text, "model"), /^(off|[A-Za-z0-9._~\/-]+)$/);
  } finally { w.done(); }
});

test("it judges; it does not act: no push, no send, no spend beyond the one call", () => {
  const src = readFileSync(MODEL, "utf8");
  const codeOnly = readFileSync(MODEL, "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.doesNotMatch(codeOnly, /^\s*(git|gh|curl|ssh|scp|rsync)\s/m, "the reviewer acts on the world");
  const w = world(GOOD);
  try {
    const before = readdirSync(w.home).sort();
    review(w);
    assert.deepEqual(readdirSync(w.home).sort(), before, "the reviewer wrote into the clock home");
  } finally { w.done(); }
});
