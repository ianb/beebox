/**
 * `retire-browser-task-2026-12` decision: every `*.browser-task.card` becomes a
 * `*.doc.card` with the same directory and basename (plan:web-data-sources,
 * Track H).
 *
 * Pure: the runner reads the box and hands over every text file and the list of
 * all file paths; this module returns the writes and deletes. A card it cannot
 * convert without losing data is a failure, and the runner then writes nothing.
 *
 * Per card:
 * - `title:` stays; without one the title is the humanized filename.
 * - The prompt body stays the body.
 * - Every other field (`closed`, `start`, `watermark`, `limit`, `last-upload`,
 *   `rescan-after`, `subject`, `runs`) is written, verbatim and in order, as
 *   a YAML block under a closing `## Retired browser-task fields` section.
 * - The global card fields (`contains`, `todos`, `symbol`, ...) stay as
 *   frontmatter. `type` goes.
 * - A field outside that list fails the card.
 *
 * The doc keeps the card's directory and basename, so `<base>.attach/` (the
 * record schema, `inbox/` batches pending or drained, `processed/`) is already
 * the doc's attachment folder and nothing in it moves. Every mention of
 * `<base>.browser-task.card` in another card or `.md` file becomes
 * `<base>.doc.card` by exact filename replacement.
 *
 * Retry: the runner writes docs, then referrers, then deletes the cards. A rerun
 * sees the card again and accepts a doc already in place when it matches what
 * this plan would write.
 */

import * as path from "node:path";
import { stringify as stringifyYaml } from "../../../lib/yaml-package.js";
import { parseFrontmatterObject, renderFrontmatterBlock, splitCardContent } from "../../../cards/frontmatter.js";
import { cardBasename } from "../../../shared/attach-path.js";

/** Global card fields (`src/cards/schema.ts` GLOBAL_CARD_FIELDS); kept as frontmatter. */
const GLOBAL_FIELDS = ["title", "contains", "contains-evidence", "todos", "symbol", "prominence", "theme"];
/** The `browser-task` schema's own fields: written into the body section. */
const TASK_FIELDS = ["closed", "start", "watermark", "limit", "last-upload", "rescan-after", "subject", "runs"];
const ALLOWED = new Set(["type", ...GLOBAL_FIELDS, ...TASK_FIELDS]);

export interface PlanInput {
  /** Every text file the runner read (`*.card`, `*.md`), by box-relative path. Cards to convert included. */
  texts: ReadonlyMap<string, string>;
}

export type WriteKind = "doc" | "referrer";

export interface PlannedWrite {
  kind: WriteKind;
  path: string;
  after: string;
}

export interface RetireBrowserTaskPlan {
  writes: PlannedWrite[];
  deletes: string[];
  failures: string[];
}

const SUFFIX = ".browser-task.card";
const escapeRegex = (text: string): string => text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

function mentionPattern(names: string[]): RegExp | null {
  if (names.length === 0) return null;
  // eslint-disable-next-line security/detect-non-literal-regexp -- every name is escaped by escapeRegex; only the boundary lookarounds are fixed text.
  return new RegExp(String.raw`(?<![\w.-])(${names.map(escapeRegex).join("|")})(?![\w.-])`, "g");
}

function humanizedStem(cardPath: string): string {
  return cardBasename(cardPath).replaceAll("_", " ").replaceAll("-", " ");
}

const FIELDS_HEADING = "## Retired browser-task fields";
const FIELDS_INTRO = "This card was a `browser-task` card, a type that no longer exists. These were its fields. The attach folder beside this card still holds `schema.json` and the `inbox/` batches.";

/** The doc text for one task card, or a failure message. */
function docFor(cardPath: string, text: string): { text: string } | { failure: string } {
  const raw = parseFrontmatterObject(text);
  if (raw === null) return { failure: "frontmatter is missing or not a YAML mapping" };
  const unknown = Object.keys(raw).filter((key) => !ALLOWED.has(key));
  if (unknown.length > 0) return { failure: `fields this migration does not map: ${unknown.join(", ")}` };

  const title = typeof raw["title"] === "string" && raw["title"].trim() !== "" ? raw["title"] : humanizedStem(cardPath);
  const doc: Record<string, unknown> = { title };
  for (const key of GLOBAL_FIELDS) {
    if (key !== "title" && raw[key] !== undefined) doc[key] = raw[key];
  }
  const kept: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (TASK_FIELDS.includes(key)) kept[key] = raw[key];
  }

  let body = splitCardContent(text).body.replace(/\s+$/, "");
  if (Object.keys(kept).length > 0) {
    const block = stringifyYaml(kept, { lineWidth: 0 }).replace(/\s+$/, "");
    const section = `${FIELDS_HEADING}\n\n${FIELDS_INTRO}\n\n\`\`\`yaml\n${block}\n\`\`\``;
    body = body === "" ? section : `${body}\n\n${section}`;
  }
  return { text: renderFrontmatterBlock(doc, body === "" ? "" : `${body}\n`) };
}

interface Rewriter {
  pattern: RegExp | null;
  replacements: ReadonlyMap<string, string>;
}

function rewriteMentions(text: string, rewriter: Rewriter): string {
  if (rewriter.pattern === null) return text;
  return text.replaceAll(rewriter.pattern, (match: string) => rewriter.replacements.get(match) ?? match);
}

export function planRetireBrowserTask(input: PlanInput): RetireBrowserTaskPlan {
  const plan: RetireBrowserTaskPlan = { writes: [], deletes: [], failures: [] };
  const cardPaths = [...input.texts.keys()].filter((p) => p.endsWith(SUFFIX)).toSorted();
  const existing: Array<{ cardPath: string; docPath: string; planned: string }> = [];
  const replacements = new Map<string, string>();
  for (const cardPath of cardPaths) {
    const stem = cardBasename(cardPath);
    replacements.set(`${stem}${SUFFIX}`, `${stem}.doc.card`);
    const docPath = path.posix.join(path.posix.dirname(cardPath), `${stem}.doc.card`);
    const doc = docFor(cardPath, input.texts.get(cardPath) ?? "");
    if ("failure" in doc) {
      plan.failures.push(`${cardPath}: ${doc.failure}`);
      continue;
    }
    plan.deletes.push(cardPath);
    if (input.texts.has(docPath)) existing.push({ cardPath, docPath, planned: doc.text });
    else plan.writes.push({ kind: "doc", path: docPath, after: doc.text });
  }
  if (plan.failures.length > 0) return plan;

  const rewriter: Rewriter = { pattern: mentionPattern([...replacements.keys()]), replacements };
  // A doc an interrupted run wrote already has its links rewritten; compare it rewritten too.
  for (const doc of existing) {
    if (rewriteMentions(input.texts.get(doc.docPath) ?? "", rewriter) !== rewriteMentions(doc.planned, rewriter)) {
      plan.failures.push(`${doc.cardPath}: ${doc.docPath} already exists with different content`);
    }
  }
  for (const write of plan.writes) write.after = rewriteMentions(write.after, rewriter);
  const planned = new Set(plan.writes.map((w) => w.path));
  for (const [file, text] of input.texts) {
    if (file.endsWith(SUFFIX) || planned.has(file)) continue;
    const after = rewriteMentions(text, rewriter);
    if (after !== text) plan.writes.push({ kind: "referrer", path: file, after });
  }
  return plan;
}
