// The facts base (canvas-loop/facts/*.yaml) as data, and the Markdown helpers
// the doc checks share (facts.test.ts, facts-coverage.test.ts). Fields and
// tiers: plan:canvas-loop-doc-staging, "Ontology".
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { parse } from "yaml";
import { canvasLoopRoot, read } from "./tea-members.js";

const KINDS = new Set(["rule", "feature", "api", "pitfall", "cost", "taste"]);
export const TIERS = ["core", "index", "topic", "omit"] as const;
export type Tier = (typeof TIERS)[number];
export const EVIDENCE = ["seen:", "not-seen:", "diagnostic:", "audit:"];
export const AUDIENCES = new Set(["author", "box"]);
/** A fact held back from publishing until the stage-D comparison is done: `tier: omit` with this `why` prefix. */
export const HELD = "held for the D comparison:";

export interface Fact {
  file: string;
  id: string;
  kind: string;
  tier: Tier;
  why: string | undefined;
  needs: string[];
  evidence: string[];
  source: string;
  audience: string[];
  text: string;
}

const TIER_SET = new Set<unknown>(TIERS);
const isTier = (x: unknown): x is Tier => TIER_SET.has(x);
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
export const isKind = (k: string): boolean => KINDS.has(k);
export const kindNames = (): string => [...KINDS].join(", ");

function stringList(value: unknown, where: string): string[] {
  if (value === undefined) return [];
  assert.ok(Array.isArray(value), `${where}: must be a list`);
  return value.map((item, i) => {
    assert.equal(typeof item, "string", `${where}[${i}]: must be a string`);
    return String(item);
  });
}

function requiredString(entry: Record<string, unknown>, { key, where }: { key: string; where: string }): string {
  const value = entry[key];
  assert.ok(typeof value === "string" && value.trim() !== "", `${where}: "${key}" is required`);
  return value;
}

function toFact(entry: unknown, file: string): Fact {
  assert.ok(isObject(entry), `${file}: each entry must be a mapping`);
  const where = `${file}.yaml ${String(entry.id ?? "(no id)")}`;
  const known = new Set(["id", "kind", "tier", "why", "needs", "evidence", "source", "audience", "text"]);
  const extra = Object.keys(entry).filter((k) => !known.has(k));
  assert.deepEqual(extra, [], `${where}: unknown fields`);
  const tier = entry.tier;
  assert.ok(isTier(tier), `${where}: tier must be one of ${TIERS.join(", ")}`);
  const why = entry.why;
  assert.ok(why === undefined || typeof why === "string", `${where}: why must be a string`);
  return {
    file,
    id: requiredString(entry, { key: "id", where }),
    kind: requiredString(entry, { key: "kind", where }),
    tier,
    why,
    needs: stringList(entry.needs, `${where} needs`),
    evidence: stringList(entry.evidence, `${where} evidence`),
    source: requiredString(entry, { key: "source", where }),
    audience: stringList(entry.audience, `${where} audience`),
    text: requiredString(entry, { key: "text", where }),
  };
}

/** Every fact, by facts file name (without `.yaml`) in file-name order, entries in file order. */
export function loadFacts(): Fact[] {
  const dir = new URL("facts/", canvasLoopRoot);
  const files = readdirSync(dir).filter((f) => f.endsWith(".yaml")).toSorted();
  assert.ok(files.length > 0, "facts/ holds no .yaml files");
  return files.flatMap((f) => {
    const list: unknown = parse(read(`facts/${f}`));
    assert.ok(Array.isArray(list), `${f}: must be a list of facts`);
    return list.map((entry) => toFact(entry, f.replace(/\.yaml$/u, "")));
  });
}

export const squash = (s: string): string => s.replaceAll(/\s+/gu, " ").trim();

/** Backticked spans outside code fences, whitespace-normalized. A span never crosses a blank line, so each paragraph pairs its own backticks; a double-backtick span may hold single backticks. */
export function identifiers(markdown: string): string[] {
  const prose = markdown.replaceAll(/^\s*```[\s\S]*?^\s*```/gmu, "");
  return prose.split(/\n\s*\n/u).flatMap((para) => [...para.matchAll(/``\s?([\s\S]+?)\s?``|`([^`]+)`/gu)].map((m) => squash(m[1] ?? m[2] ?? "")));
}

/** GitHub-style anchor of a heading's text. */
export const slug = (h: string): string =>
  h.toLowerCase().replaceAll("`", "").replaceAll(/[^a-z0-9 -]/gu, "").trim().replaceAll(" ", "-");

/** Anchors of a Markdown file's headings (outside code fences). */
export function anchors(markdown: string): Set<string> {
  return new Set(headings(markdown).map((h) => slug(h)));
}

/** Heading texts outside code fences, in order. */
export function headings(markdown: string): string[] {
  const out: string[] = [];
  let fence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*```/u.test(line)) fence = !fence;
    const m = fence ? null : /^#{1,6} (.+)$/u.exec(line);
    if (m) out.push(m[1] ?? "");
  }
  return out;
}

export interface Block {
  /** 1-based number among the file's blank-line-separated blocks. */
  n: number;
  /** Anchor of the heading the block sits under (a heading line in the block counts). */
  heading: string;
  /** The block without its heading lines. */
  body: string;
}

/** Blank-line-separated blocks of a Markdown file; a whitespace-only line separates. */
export function blocks(markdown: string): Block[] {
  const lines = markdown.split("\n");
  const fenced: boolean[] = [];
  let fence = false;
  for (const line of lines) {
    const opens = /^\s*```/u.test(line);
    fenced.push(fence || opens);
    if (opens) fence = !fence;
  }
  const out: Block[] = [];
  let heading = "";
  let cur: number[] = [];
  const flush = (): void => {
    if (cur.length === 0) return;
    const body: string[] = [];
    for (const i of cur) {
      const line = lines[i] ?? "";
      const m = fenced[i] === true ? null : /^#{1,6} (.+)$/u.exec(line);
      if (m) heading = slug(m[1] ?? "");
      else body.push(line);
    }
    out.push({ n: out.length + 1, heading, body: body.join("\n") });
    cur = [];
  };
  for (const [i, line] of lines.entries()) {
    if (line.trim() === "") flush();
    else cur.push(i);
  }
  flush();
  return out;
}

/** Top-level list items of a block body: a line at column 0 starting `- ` or `1. ` opens one. */
export function listItems(body: string): string[] {
  const out: string[] = [];
  for (const line of body.split("\n")) {
    if (out.length === 0 || /^(?:- |\d+\. )/u.test(line)) out.push(line);
    else out[out.length - 1] += `\n${line}`;
  }
  return out;
}

/** `TEA.md#pictures/73` → { doc: "TEA.md", anchor: "pictures", blocks: [73] }; null for `new`. */
export function parseSource(source: string): { doc: string; anchor: string; blocks: number[] } | null {
  if (source === "new") return null;
  const m = /^(TEA\.md|BRUSHES\.md)#([\w-]+)(?:\/([\d,]+))?$/u.exec(source);
  assert.ok(m !== null, `source "${source}" must be new or TEA.md#… / BRUSHES.md#…, with an optional /<block>[,<block>]`);
  return { doc: m[1] ?? "", anchor: m[2] ?? "", blocks: (m[3] ?? "").split(",").filter(Boolean).map(Number) };
}

/** The pinned copies of the retired reference files that the base must cover. */
export const FIXTURES = ["TEA.md", "BRUSHES.md"] as const;
export const fixture = (doc: string): string => read(`test/docs/fixtures/${doc}.txt`);
