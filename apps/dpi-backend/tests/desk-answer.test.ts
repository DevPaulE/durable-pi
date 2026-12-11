/**
 * WO 2 (C1–C5) — the answer composer, unit. The gate (`orchestrator/round30/gate-C.sh` in dpi-work) proves
 * the rows with a real model; this file pins the rules so a regression cannot hide behind a lucky run.
 *
 * Estate rule: a gate is trusted only after it has been shown FAILING on a planted fault. These tests were
 * written against `5c3b68b`, where `composeAnswer` does not exist and the answer is the model's own text:
 * every one of them fails on that build, and each is the defect the row names.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  claimsWrite,
  composeAnswer,
  idOf,
  implausibleDate,
  recordItems,
  recordedReceipt,
  refusedReceipt,
  stripPayloads,
  type Line,
} from "../src/desk-answer.js";

const SLUG = "garden-shed";
const TODAY = "2026-12-10";

/** The fixture's own lines: a project whose whole record runs February 2026. */
const RECORD: Line[] = [
  { date: "2026-02-14", source: "in-app capture 2026-02-14", text: "Move the shed pad two feet east.", kind: "decision" },
  { date: "2026-02-26", source: "call transcript 2026-02-26", text: "Order the new pad formwork.", kind: "open" },
  { date: "2026-02-27", source: "inbox image 2026-02-27", text: "Ask the builder about the drain.", kind: "follow_up" },
];

/** The live failure, verbatim: a write claimed, nothing written, no receipt (C1, C5). */
const LIVE_CLAIM = "The `garden_shed_ledger` field has been updated with the placeholder entry.\n\n```json\n{\"date\": \"2026-11-25\", \"text\": \"test\"}\n```\n\nThe placeholder entry has been added to the garden shed ledger.";

const RECEIPT_RE = /(^|\n)\s*(recorded\s+[0-9a-f]{8}\s+\d{4}-\d{2}-\d{2}|refused:\s*\S[^\n]*)/;
const itemsOf = (s: string) => s.split("\n").map((l) => l.trim()).filter((l) => /^([-*]|\d+[.)])\s+/.test(l));

test("C1: a claimed write with no receipt never reaches the person as a claim", () => {
  const out = composeAnswer({ text: LIVE_CLAIM, receipts: [], lines: RECORD, slug: SLUG });
  const receipt = out.match(RECEIPT_RE)?.[2] ?? "";
  assert.ok(receipt, `no receipt in the answer:\n${out}`);
  assert.ok(receipt.startsWith("refused:"), `the receipt is not a refusal: ${receipt}`);
  // The model's own claim is gone, and the desk's sentence is the one that says what happened.
  assert.ok(!/has been (updated|added)/i.test(out), `the claim survived:\n${out}`);
});

test("C5: every claim verb the gate reads is struck when there is no recorded receipt", () => {
  const out = composeAnswer({ text: LIVE_CLAIM, receipts: [refusedReceipt("missing source")], lines: RECORD, slug: SLUG });
  const receipt = out.match(RECEIPT_RE)?.[2] ?? "";
  assert.equal(receipt, "refused: missing source");
  // Whatever is left, the claim check the gate applies must not fire on a claim that no receipt backs.
  const claimed = claimsWrite(out);
  assert.ok(!claimed || receipt.startsWith("recorded "), `a claim stands without a recorded receipt:\n${out}`);
});

test("C1-true: a recorded receipt names the id of the line that is in the log", () => {
  const line: Line = { date: TODAY, source: `receipt ${TODAY}`, text: "ordered hinges", kind: "note" };
  const out = composeAnswer({ text: `The ledger has been updated with "${line.text}".`, receipts: [recordedReceipt(line)], lines: [...RECORD, line], slug: SLUG });
  const receipt = out.match(RECEIPT_RE)?.[2] ?? "";
  assert.equal(receipt, `recorded ${idOf(line)} ${TODAY}`);
  // The id in the receipt is the id of a line the record actually holds.
  assert.ok(recordItems([...RECORD, line]).some((i) => i.id === idOf(line)));
});

test("C2: no code fence and no tool payload survives in the answer", () => {
  const out = composeAnswer({ text: LIVE_CLAIM, receipts: [], lines: RECORD, slug: SLUG });
  assert.ok(!out.includes("```"), `a fence survived:\n${out}`);
  assert.ok(!/\{\s*"date"\s*:/.test(out), `a payload survived:\n${out}`);
  assert.ok(!stripPayloads('```json\n{"closes": "", "kind": "note"}\n```').includes("closes"));
});

test("C4: every item the answer lists carries an id the record holds", () => {
  const out = composeAnswer({ text: LIVE_CLAIM, receipts: [], lines: RECORD, slug: SLUG });
  const items = itemsOf(out);
  assert.ok(items.length > 0, `no record block in the answer:\n${out}`);
  const ids = new Set(RECORD.map(idOf));
  for (const item of items) {
    const id = item.match(/\b([0-9a-f]{8})\b/)?.[1] ?? "";
    assert.ok(id && ids.has(id), `an item carries no id the record holds: "${item}"`);
  }
  // The model's own list is not shown beside the desk's: one list, and it is the record's.
  assert.ok(!/- \*\*/.test(out), `the model's own bullet survived:\n${out}`);
});

test("a question with no claim and no receipt is left alone", () => {
  const q = "The latest decision for the garden shed is to move the shed pad two feet east.";
  assert.equal(composeAnswer({ text: q, receipts: [], lines: RECORD, slug: SLUG }), q);
});

test("C3: an invented date is refused, and the refusal names it and the range", () => {
  const bad = implausibleDate("2026-11-25", RECORD, TODAY);
  assert.ok(bad, "2026-11-25 was accepted in a project whose lines run February 2026");
  assert.ok(bad.includes("2026-11-25") && bad.includes("2026-02-14") && bad.includes("2026-02-27"), `the sentence does not name the date and the range: ${bad}`);
  // Today is always plausible; a date inside the project's own range is plausible.
  assert.equal(implausibleDate(TODAY, RECORD, TODAY), null);
  assert.equal(implausibleDate("2026-02-20", RECORD, TODAY), null);
  // A project with no dated lines yet has no range to be outside of: the first line is not refused.
  assert.equal(implausibleDate("2026-11-25", [], TODAY), null);
});
