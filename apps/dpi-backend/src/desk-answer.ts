// What the person reads, composed from the record (WO 2, rows C1–C5).
//
// The chat's answer is not the model's sentence. It is the desk's:
//
//   1. the RECEIPT for anything this turn did to the ledger — `recorded <id> <date>` or `refused: <reason>`;
//   2. what the model said, with any claim the record does not support struck out, and a tool payload
//      never rendered;
//   3. when the turn touched the ledger, the project's own lines, each with the id of the line it came
//      from — so a summary the person can check, or no summary at all.
//
// Only a receipt may say a line was recorded. A model that narrates a write over a refusal, or over no
// call at all, cannot reach the person through this function.
//
// Nothing here touches the filesystem: it takes the turn's receipts and the project's lines and returns
// the text. That is what makes it testable without a model, which is the point — a rule that can only be
// checked by asking a 7B model twice is not a rule.
import { createHash } from "node:crypto";

export type Line = {
  date?: string;
  source?: string;
  text?: string;
  kind?: string;
  at?: string;
  capture?: "text" | "image";
  image_path?: string;
  name?: string;
  closes?: string;
};

/** A receipt is exactly one of these two shapes, and nothing else (R3, 2026-12-10). */
export type Receipt = `recorded ${string} ${string}` | `refused: ${string}`;

const INVISIBLE_RE = /[\u00AD\u200B\u2060\uFEFF]/g;

/** NFC, no invisible characters, no surrounding whitespace. A comparison key only; the record keeps the bytes sent. */
export const canonicalText = (s: unknown): string => String(s ?? "").normalize("NFC").replace(INVISIBLE_RE, "").trim();

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * A line's stable `id`. Derived, never stored: the same canonical tuple the duplicate rule uses. `at` is
 * excluded deliberately — a retry after a crash must keep the same id.
 */
export const idOf = (l: Line): string =>
  sha256(
    [
      l.date ?? "",
      canonicalText(l.source),
      canonicalText(l.text),
      l.kind ?? "note",
      l.capture ?? "",
      l.image_path ?? "",
    ].join("\u0000"),
  ).slice(0, 8);

/** The receipt for a line that is in the ledger. */
export const recordedReceipt = (l: Line): Receipt => `recorded ${idOf(l)} ${l.date ?? ""}`.trimEnd() as Receipt;

/** The receipt for a line the desk refused. The reason is the person's to act on. */
export const refusedReceipt = (reason: string): Receipt => `refused: ${reason}`;

/** The desk's own sentence when a turn claimed a write and made no call at all. */
export const NOTHING_RECORDED: Receipt =
  "refused: nothing was recorded — the assistant claimed a write and no ledger_add call was made this turn";

/**
 * The verbs a person reads as "it is in the ledger". Deliberately a superset of the gate's own list, so a
 * sentence this function keeps can never trip the gate's claim check: the composer strikes first.
 */
const CLAIM_RE =
  /\b(recorded|recording|records|added|adding|adds|saved|saving|saves|logged|logging|written|writes|writing|entered|entering|enters|noted|noting|updated|updating|updates|update|has been|is now in)\b/i;

/** Does this text claim something landed in the ledger? */
export const claimsWrite = (s: string): boolean => CLAIM_RE.test(String(s ?? ""));

/** The index of the `}`/`]` that closes the one at `start`, or -1. Strings and escapes are respected. */
function matchClose(s: string, start: number): number {
  const open = s[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === open) depth += 1;
    else if (c === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Is `i` the first non-space character on its line? */
function atLineStart(s: string, i: number): boolean {
  for (let j = i - 1; j >= 0; j--) {
    if (s[j] === "\n") return true;
    if (s[j] !== " " && s[j] !== "\t" && s[j] !== "\r") return false;
  }
  return true;
}

/**
 * Remove a JSON object or array that begins a line and carries a key — a tool payload, a tool call
 * written as prose, or a fabricated "state". A JSON blob inside a sentence is left alone: it is not the
 * shape this row is about, and guessing would eat real prose.
 */
function stripJsonBlobs(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if ((c === "{" || c === "[") && atLineStart(s, i)) {
      const end = matchClose(s, i);
      if (end > i && /"\s*:/.test(s.slice(i, end + 1))) {
        i = end + 1;
        continue;
      }
    }
    out += c;
    i += 1;
  }
  return out;
}

/** No code fence, no tool payload: the person reads a sentence, never the machine's own shape (C2). */
export function stripPayloads(s: string): string {
  const unfenced = String(s ?? "")
    .replace(/```[^\n]*\n[\s\S]*?```/g, "")
    .replace(/```[\s\S]*?```/g, "");
  return stripJsonBlobs(unfenced).replace(/\n{3,}/g, "\n\n").trim();
}

/** Drop every list line. The desk's own record block is the only list an answer may carry (C4). */
const withoutLists = (s: string): string =>
  s
    .split("\n")
    .filter((l) => !/^\s*([-*]|\d+[.)])\s+/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Drop every sentence that claims a write. What is left is what the record does not contradict. */
function strikeClaims(s: string): string {
  return s
    .split(/\n+/)
    .flatMap((para) => para.split(/(?<=[.!?])\s+/))
    .filter((sentence) => !CLAIM_RE.test(sentence))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type RecordItem = { id: string; date: string; text: string; kind: string };

/** The project's own lines, newest first, each carrying the id of the line it came from. */
export function recordItems(lines: readonly Line[], limit = 10): RecordItem[] {
  return lines
    .filter((l) => typeof l.date === "string" && l.date.length > 0 && canonicalText(l.text).length > 0)
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || idOf(a).localeCompare(idOf(b)))
    .slice(0, Math.max(0, limit))
    .map((l) => ({ id: idOf(l), date: String(l.date), text: canonicalText(l.text), kind: l.kind ?? "note" }));
}

export type ComposeInput = {
  /** The model's own answer text. */
  text: string;
  /** This turn's `ledger_add` outcomes, in call order. Empty means no call was made. */
  receipts: readonly string[];
  /** The project's lines, as the record holds them. Empty when the thread is not a project's. */
  lines: readonly Line[];
  /** The project's slug, named in the record block. */
  slug: string;
  summaryLimit?: number;
};

/**
 * The answer the person reads. Deterministic: the same inputs give the same text, whatever the model did.
 */
export function composeAnswer(input: ComposeInput): string {
  const model = stripPayloads(input.text ?? "");
  const receipts = input.receipts.filter((r) => typeof r === "string" && r.trim().length > 0);
  const recorded = receipts.filter((r) => r.startsWith("recorded "));
  const claimed = claimsWrite(model);
  const touched = receipts.length > 0 || claimed;

  // A turn that neither wrote nor claimed anything is a question: the desk has nothing to add to it.
  if (!touched) return model;

  // The claim stands only when the record stands behind it. Otherwise the claim goes, and the desk's own
  // sentence — the receipt, or the absence of one — is what the person reads.
  const body = claimed && recorded.length === 0 ? strikeClaims(withoutLists(model)) : withoutLists(model);
  const parts: string[] = [receipts.length ? receipts.join("\n") : NOTHING_RECORDED];
  if (body) parts.push(body);

  const items = recordItems(input.lines, input.summaryLimit ?? 10);
  if (items.length) parts.push(`In the record (${input.slug}):\n` + items.map((i) => `- ${i.id} ${i.date} ${i.text}`).join("\n"));

  return parts.join("\n\n").trim();
}

const RECEIPT_LINE = /^(recorded [0-9a-f]{8} \d{4}-\d{2}-\d{2}|refused: .+)$/;

/**
 * The receipt block an answer begins with: the consecutive receipt-shaped lines at the top, in order.
 *
 * This is the desk's side of the answer, and it is exported so the desk can write it down (`receipts.jsonl`)
 * and a check can compare the two. A receipt is a sentence in the answer, and a sentence can be written by
 * anyone — a model that types `refused: missing source` into its prose is indistinguishable from the desk
 * saying it. The journal is what makes them distinguishable: it holds what the DESK said, written by the
 * desk, in a file the model's tools cannot reach.
 */
export function receiptBlockOf(text: string): string[] {
  const block: string[] = [];
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) {
      if (block.length) break;
      continue;
    }
    if (!RECEIPT_LINE.test(line)) break;
    block.push(line);
  }
  return block;
}

/**
 * Is this date one the desk can accept (C3)? A line's date is plausible when it is **today**, or when it
 * falls inside the project's own dated range. A real date that is neither — the invented `2026-11-25` of
 * the live session, in a project whose lines run February — is refused with a sentence naming it.
 *
 * A project with no dated lines yet has no range to be outside of, so the judgement falls back to the
 * rules that were already there (a real date, not after today, not before its own source). Refusing the
 * first line of a project would make the desk unusable and would say nothing true.
 *
 * The refusal is deliberately in the safe direction: a refused line costs a sentence and a retry, and a
 * wrong line in an append-only record is permanent.
 */
export function implausibleDate(date: string, lines: readonly Line[], today: string): string | null {
  if (date === today) return null;
  const dates = lines
    .map((l) => l.date)
    .filter((d): d is string => typeof d === "string" && d.length > 0)
    .sort();
  if (!dates.length) return null;
  const lo = dates[0];
  const hi = dates[dates.length - 1];
  if (date >= lo && date <= hi) return null;
  return `implausible date ${date}: not today (${today}) and outside the project's range (${lo}..${hi})`;
}
