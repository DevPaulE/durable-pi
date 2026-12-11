/**
 * Round 32 — the taste module, unit. The gate (`dpi-work/orchestrator/round32/gate.sh`) exercises the same
 * behaviour through `check.mjs`; this file pins it in the repo so a regression between gate runs fails loudly.
 *
 * Fail-first: on `5c3b68b` the module and the vision file do not exist, so every case here fails on the import.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import productVisionHarness, { CUSTOM_TYPE, FAULT, alreadyInjected, readPart, visionMessage } from "../src/harness/product-vision.js";

const VISION = join(import.meta.dirname, "..", "..", "..", ".pi", "product-vision", "PRODUCT_VISION.md");

/** The harness API the source module is written against, with the flag settable after registration. */
function harness(flag: () => unknown) {
  const handlers: Record<string, (event: unknown, ctx: unknown) => unknown> = {};
  const flags: string[] = [];
  productVisionHarness({
    registerFlag: (name) => { flags.push(name); },
    getFlag: () => flag(),
    on: (event, handler) => { handlers[event] = handler as never; },
  });
  const start = (branch: unknown[]) => handlers.before_agent_start({}, { sessionManager: { getBranch: () => branch } });
  return { flags, start };
}

test("the flag is registered, and the hook is on before_agent_start", () => {
  const h = harness(() => JSON.stringify({ file: VISION }));
  assert.deepEqual(h.flags, ["product-vision"]);
});

test("T1: the first start hands the agent one tagged message carrying the file", () => {
  const h = harness(() => JSON.stringify({ file: VISION }));
  const r = h.start([]) as { message: { customType: string; content: string; display: boolean; details: { file: string } } };
  assert.ok(r && r.message, "no message was returned");
  assert.equal(r.message.customType, CUSTOM_TYPE);
  assert.equal(r.message.display, false, "taste is context, not a message to the person");
  assert.equal(r.message.details.file, VISION);
  assert.match(r.message.content, /<product-vision>/);
  assert.match(r.message.content, /refuses to ship/);
  assert.match(r.message.content, /receipt/, "the vision must carry what the desk refuses to ship");
});

test("T2: a second start in the same session returns nothing", () => {
  const h = harness(() => JSON.stringify({ file: VISION }));
  h.start([]);
  assert.equal(h.start([{ type: "custom_message", customType: CUSTOM_TYPE }]), undefined);
  assert.equal(alreadyInjected([{ type: "custom_message", customType: CUSTOM_TYPE }]), true);
  assert.equal(alreadyInjected([{ type: "custom_message", customType: "something-else" }]), false);
  assert.equal(alreadyInjected([{ type: "user" }]), false);
});

test("T3: a missing, empty or unset file is a loud Harness fault", () => {
  const dir = mkdtempSync(join(tmpdir(), "pv-"));
  try {
    const empty = join(dir, "empty.md");
    writeFileSync(empty, "   \n");
    const cases: [string, unknown][] = [
      ["unset", undefined],
      ["not JSON", "just-a-path"],
      ["no file", JSON.stringify({})],
      ["missing file", JSON.stringify({ file: join(dir, "nope.md") })],
      ["empty file", JSON.stringify({ file: empty })],
    ];
    for (const [what, flag] of cases) {
      const h = harness(() => flag);
      assert.throws(() => h.start([]), (e: Error) => e.message.startsWith(FAULT), `${what} was not a Harness fault`);
    }
    assert.throws(() => readPart(JSON.stringify({ file: join(dir, "nope.md") })), /is missing/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("T4: the desk's vision carries the refusal — a claim without a receipt", () => {
  const { text } = readPart(JSON.stringify({ file: VISION }));
  assert.match(text, /claim without a receipt/i);
  assert.match(text, /recorded <id> <date>/);
  assert.match(text, /refused: <reason>/);
});

test("the preamble names where the text came from, and the message is not shown to the person", () => {
  const m = visionMessage("/tmp/x.md", "  body  ");
  assert.match(m.content, /before your first turn/);
  assert.match(m.content, /<product-vision>\nbody\n<\/product-vision>/);
  assert.equal(m.display, false);
});
