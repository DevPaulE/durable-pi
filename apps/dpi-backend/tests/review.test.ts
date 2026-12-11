/**
 * Round 35 — the review, unit. The gate (`dpi-work/orchestrator/round35/gate.sh`) exercises the same path
 * with a good and a bad outcome; this file pins the facts in the repo so a regression between gate runs
 * fails loudly, and covers the cases the gate does not reach.
 *
 * Fail-first: on `92ab3d9` there is no `review/`, so every case here fails on the missing script.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..", "..", "..");
const REVIEW = join(SRC, "review", "run.sh");
const VISION = join(SRC, ".pi", "product-vision", "PRODUCT_VISION.md");

function scratch() {
  const home = mkdtempSync(join(tmpdir(), "review-home-"));
  mkdirSync(join(home, "runs"), { recursive: true });
  return { home, done: () => rmSync(home, { recursive: true, force: true }) };
}

/** An outcome as the worker writes one. */
function outcome(home: string, runid: string, fields: Record<string, string>) {
  const body = Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n");
  writeFileSync(join(home, "runs", `${runid}.outcome`), body + "\n");
}

function review(home: string, runid: string) {
  const r = spawnSync("sh", [REVIEW, runid], { encoding: "utf8", env: { ...process.env, CLOCK_HOME: home } });
  const record = join(home, "runs", `${runid}.review`);
  return { r, text: existsSync(record) ? readFileSync(record, "utf8") : "" };
}

/** A named field at column 0, first match — the same rule the gate reads by. */
const field = (text: string, name: string) =>
  (text.match(new RegExp(`^${name}:[ \\t]*(.*)$`, "m")) || [])[1] ?? "";
const count = (text: string, name: string) => (text.match(new RegExp(`^${name}:`, "gm")) || []).length;

const GOOD = { outcome: "ok-run", entry: "adw-ledger-drain", workflow: "adw-ledger-drain", worker_rc: "0", receipt: "closed one open item in project garden-shed" };
const BARE = { outcome: "no-run", entry: "adw-ledger-drain", workflow: "adw-ledger-drain", worker_rc: "0", receipt: "done" };

test("V1 + V3: the code gates run, and the verdict is per criterion", () => {
  const s = scratch();
  try {
    outcome(s.home, "ok-run", GOOD);
    const { text } = review(s.home, "ok-run");
    assert.ok(count(text, "gate") >= 1, "no code gate ran");
    assert.ok(count(text, "criterion") >= 2, "the verdict is not per criterion");
    assert.equal(count(text, "criterion"), count(text, "verdict") - 1, "a criterion carries no verdict of its own");
  } finally { s.done(); }
});

test("V2: every taste line a criterion cites is a line the vision actually holds", () => {
  const s = scratch();
  try {
    outcome(s.home, "ok-run", GOOD);
    const { text } = review(s.home, "ok-run");
    const vision = readFileSync(VISION, "utf8");
    const cites = text.split("\n").filter((l) => l.startsWith("taste:")).map((l) => l.replace(/^taste:[ \t]*/, ""));
    assert.ok(cites.length >= 2, "the review cites no taste");
    for (const c of cites) assert.ok(vision.includes(c), `the review cites a line the vision does not hold: ${c}`);
  } finally { s.done(); }
});

test("V5: an outcome that passes every gate and criterion is ship", () => {
  const s = scratch();
  try {
    outcome(s.home, "ok-run", GOOD);
    const { text } = review(s.home, "ok-run");
    assert.equal(field(text, "verdict"), "ship");
    assert.equal(field(text, "gates").includes("0 failed"), true, `the summary contradicts the verdict: ${field(text, "gates")}`);
  } finally { s.done(); }
});

test("V4: a bare-status receipt is needs-human, and the reason names it", () => {
  const s = scratch();
  try {
    outcome(s.home, "no-run", BARE);
    const { text } = review(s.home, "no-run");
    assert.equal(field(text, "verdict"), "needs-human");
    assert.match(field(text, "reason"), /receipt-names-the-effect/);
    assert.match(field(text, "reason"), /bare status/);
    // and the criterion that failed says so on its own line
    assert.equal(field(text, "criterion"), "receipt");
    assert.equal(field(text, "verdict"), "needs-human");
  } finally { s.done(); }
});

test("a receipt naming a file that is not on disk fails its gate", () => {
  const s = scratch();
  try {
    outcome(s.home, "ghost", { ...GOOD, outcome: "ghost", receipt: "wrote work/ghost.md — claimed garden-shed" });
    const { text } = review(s.home, "ghost");
    assert.equal(field(text, "verdict"), "needs-human");
    assert.match(field(text, "reason"), /receipt-artefact-exists/);
    // and when the file IS there, the same receipt ships
    mkdirSync(join(s.home, "work"), { recursive: true });
    writeFileSync(join(s.home, "work", "ghost.md"), "a work order\n");
    const again = review(s.home, "ghost");
    assert.equal(field(again.text, "verdict"), "ship");
  } finally { s.done(); }
});

test("a worker that failed in silence is needs-human, and the loudness criterion fails", () => {
  const s = scratch();
  try {
    outcome(s.home, "rc-fail", { ...GOOD, outcome: "rc-fail", worker_rc: "3" });
    const { text } = review(s.home, "rc-fail");
    assert.equal(field(text, "verdict"), "needs-human");
    assert.match(text, /^criterion: loudness$/m);
    assert.match(text, /worker-succeeded — fail/);
  } finally { s.done(); }
});

test("an outcome reviewed under the wrong run id fails the binding gate", () => {
  const s = scratch();
  try {
    outcome(s.home, "a-run", GOOD);
    writeFileSync(join(s.home, "runs", "other-run.outcome"), readFileSync(join(s.home, "runs", "a-run.outcome")));
    const { text } = review(s.home, "other-run");
    assert.equal(field(text, "verdict"), "needs-human");
    assert.match(text, /outcome-bound — fail/);
  } finally { s.done(); }
});

test("the review decides; it does not act: the only thing it writes is the review record", () => {
  const s = scratch();
  try {
    outcome(s.home, "ok-run", GOOD);
    const before = readdirSync(join(s.home, "runs")).sort();
    review(s.home, "ok-run");
    const after = readdirSync(join(s.home, "runs")).sort();
    assert.deepEqual(after, [...before, "ok-run.review"].sort(), "the review wrote something else");
    // no merge, no send, no spend anywhere in the review's own source
    for (const f of ["run.sh", "gates.sh"]) {
      const src = readFileSync(join(SRC, "review", f), "utf8");
      assert.doesNotMatch(src, /^\s*(git|gh|curl|ssh|scp|rsync)\s/m, `${f} acts on the world`);
    }
  } finally { s.done(); }
});

test("a missing outcome is a loud fault, not a silent ship", () => {
  const s = scratch();
  try {
    const { r, text } = review(s.home, "never-ran");
    assert.equal(r.status, 0, "the review itself should complete");
    assert.equal(field(text, "verdict"), "needs-human");
    assert.match(field(text, "reason"), /outcome-present/);
  } finally { s.done(); }
});
