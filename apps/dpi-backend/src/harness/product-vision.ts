/**
 * product-vision: hands the desk's agent its opinions before its first turn — what the desk is, how it feels,
 * and what it refuses to ship.
 *
 * BORROWED, NOT INVENTED. Source: the lesson 4 repo (`~/AgenticEngineerVS/ia3-4`, `330722c`),
 * `apps/ial-worker/apps/software-factory/harness_engineering/product-vision/product-vision.ts`. What was taken
 * and why: `dpi-work/BORROW-clock-and-taste-module-2026-12-10.md` §B. The shape IS the borrow:
 *
 *   * a flag names a file, as JSON `{file}`;
 *   * one `before_agent_start` hook returns ONE custom message, tagged, with the file's text;
 *   * once per session — a correction or a provider retry resumes the session and is not handed it twice;
 *   * a missing or empty file is a loud `Harness fault:`, never a silent pass. A missing fact is loud.
 *
 * NOT YET WIRED, AND IT SAYS SO RATHER THAN LOOKING WIRED. The desk's harness is pi-durable 1.0.3, and it has
 * neither a flag registry nor a `before_agent_start` event: its generation hooks are
 * beforeRequest / afterResponse / onYield / afterTools (`@earendil-works/pi-durable` `harness/types.d.ts`).
 * This module is therefore written against the source harness's API, which the round-32 gate exercises directly
 * by calling the default export with that API. Adapting it onto `GenerationHooks.beforeRequest`, with the
 * once-per-session check read from the conversation instead of a session branch, is the next primitive. Until
 * that lands, the desk does not inject this vision — and the desk's own principle is that an unwired thing must
 * say so.
 *
 * One deliberate divergence from the source: a flag that is not JSON is reported as a `Harness fault:` too. The
 * source lets `JSON.parse` throw a bare `SyntaxError`, which is loud but does not name the flag.
 */
import { readFileSync } from "node:fs";

/** The tag the injected message carries, and the tag the once-per-session check looks for. */
export const CUSTOM_TYPE = "product-vision";

/** Every fault this module raises starts with this, so a caller can turn it into a failed phase. */
export const FAULT = "Harness fault: ";

interface SessionEntry {
  type: string;
  customType?: string;
}

interface Context {
  sessionManager: { getBranch(): SessionEntry[] };
}

interface InjectedMessage {
  customType: string;
  content: string;
  display: boolean;
  details: Record<string, unknown>;
}

interface HarnessApi {
  registerFlag(name: string, options: { type: "string"; description: string }): void;
  getFlag(name: string): unknown;
  on(
    event: "before_agent_start",
    handler: (event: unknown, ctx: Context) => { message: InjectedMessage } | undefined,
  ): void;
}

/** The file the flag names, or a harness fault that says what is wrong. */
export function readPart(flag: unknown): { file: string; text: string } {
  if (typeof flag !== "string" || !flag) throw new Error(`${FAULT}--product-vision is not set`);
  let parsed: { file?: unknown };
  try {
    parsed = JSON.parse(flag) as { file?: unknown };
  } catch {
    throw new Error(`${FAULT}--product-vision is not JSON: expected {"file": "<path>"}`);
  }
  const file = parsed?.file;
  if (typeof file !== "string" || !file) throw new Error(`${FAULT}--product-vision needs a file`);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`${FAULT}product-vision file ${file} is missing`);
  }
  if (!text.trim()) throw new Error(`${FAULT}product-vision file ${file} is empty`);
  return { file, text };
}

/** True once this session already holds the message: inject it once per session, not once per start. */
export function alreadyInjected(entries: readonly SessionEntry[]): boolean {
  return entries.some((e) => e.type === "custom_message" && e.customType === CUSTOM_TYPE);
}

/** The message the agent is handed, tagged, with the file's text and where it came from. */
export function visionMessage(file: string, text: string): InjectedMessage {
  return {
    customType: CUSTOM_TYPE,
    content:
      "# The desk's vision\n\n" +
      "Code handed you this before your first turn: the desk's opinions — what it is, how it feels, and what it " +
      "refuses to ship.\n\n" +
      `<product-vision>\n${text.trim()}\n</product-vision>`,
    display: false,
    details: { file, chars: text.length },
  };
}

export default function productVisionHarness(pi: HarnessApi): void {
  pi.registerFlag("product-vision", {
    type: "string",
    description: "The desk's vision file as JSON: {file}",
  });
  pi.on("before_agent_start", (_event, ctx) => {
    if (alreadyInjected(ctx.sessionManager.getBranch())) return undefined;
    const { file, text } = readPart(pi.getFlag("product-vision"));
    return { message: visionMessage(file, text) };
  });
}
