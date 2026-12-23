/** Rules a finished slice must pass. Pure: every input is passed in. */
import type { Cut, Evidence, Facts, Feature, Row } from "./schema.js";

export interface CheckInput {
  slice: string;
  rows: Row[];
  /** Every row surveyed so far, for merge targets and deleted importers. */
  allRows: Map<string, Row>;
  facts: Facts;
  features: Feature[];
  text: Map<string, string>;
  paths: ReadonlySet<string>;
  search: (query: { search: string; within: string[] }) => string[];
}

/** How far a quote may sit from the line it cites. */
const QUOTE_DRIFT = 3;

const squash = (text: string): string => text.replaceAll(/\s+/g, " ").trim();

function quoteProblem(evidence: { at: string; quote: string }, text: Map<string, string>): string | null {
  const colon = evidence.at.lastIndexOf(":");
  const path = evidence.at.slice(0, colon);
  const line = Number(evidence.at.slice(colon + 1));
  const source = text.get(path);
  if (source === undefined) return `evidence names ${path}, which is not a tracked text file`;
  const span = evidence.quote.split("\n").length;
  const near = source.split("\n").slice(Math.max(0, line - 1 - QUOTE_DRIFT), line + span + QUOTE_DRIFT);
  if (squash(near.join("\n")).includes(squash(evidence.quote))) return null;
  return `quote is not at ${evidence.at}: ${evidence.quote.slice(0, 60)}`;
}

function searchProblem(evidence: { search: string; in: string[]; hits: string[] }, input: CheckInput): string | null {
  const actual = input.search({ search: evidence.search, within: evidence.in });
  const claimed = new Set(evidence.hits);
  const missing = actual.filter((path) => !claimed.has(path));
  const extra = evidence.hits.filter((path) => !actual.includes(path));
  if (missing.length + extra.length === 0) return null;
  return `search "${evidence.search}" differs when run again: not listed ${missing.slice(0, 5).join(", ") || "none"}; listed but absent ${extra.slice(0, 5).join(", ") || "none"}`;
}

function evidenceProblems(list: Evidence[] | undefined, input: CheckInput): string[] {
  return (list ?? [])
    .map((item) => ("at" in item ? quoteProblem(item, input.text) : searchProblem(item, input)))
    .filter((problem) => problem !== null);
}

function mergeProblems(finding: Row | Cut, input: CheckInput): string[] {
  if (finding.into === undefined) return [];
  const target = finding.into.replace(/:\d+$/, "");
  if (!input.paths.has(target)) return [`into names ${target}, which does not exist`];
  const verdict = input.allRows.get(target)?.verdict;
  return verdict === "delete" || verdict === "merge" ? [`into names ${target}, itself marked ${verdict}`] : [];
}

function cutProblems(row: Row, input: CheckInput): string[] {
  const cuts = (row.cuts ?? []).toSorted((a, b) => a.lines[0] - b.lines[0]);
  const problems: string[] = [];
  const length = (input.text.get(row.path) ?? "").split("\n").length;
  if (cuts.length > 0 && row.verdict !== "keep") problems.push("cuts belong only in a kept file");
  let last = 0;
  for (const cut of cuts) {
    const [start, end] = cut.lines;
    if (start > end || end > length) problems.push(`cut ${String(start)}-${String(end)} is not a range in the file`);
    if (start <= last) problems.push(`cut ${String(start)}-${String(end)} overlaps the one before it`);
    last = end;
    problems.push(...evidenceProblems(cut.evidence, input), ...mergeProblems(cut, input));
  }
  return problems;
}

function rowProblems(row: Row, input: CheckInput): string[] {
  const known = new Set(input.features.map((feature) => feature.id));
  const problems = row.features.filter((id) => !known.has(id)).map((id) => `unknown feature ${id}`);
  if (row.features.length === 0 && row.verdict === "keep") problems.push("serves no feature but is kept");
  problems.push(...evidenceProblems(row.evidence, input), ...mergeProblems(row, input), ...cutProblems(row, input));
  if (row.verdict === "delete" && (row.callers ?? []).length === 0) {
    const importers = input.facts.files.find((file) => file.path === row.path)?.importers ?? [];
    const kept = importers.filter((path) => input.allRows.get(path)?.verdict !== "delete");
    if (kept.length > 0) problems.push(`delete, but ${kept.slice(0, 3).join(", ")} imports it; explain in callers`);
  }
  return problems;
}

export function checkSlice(input: CheckInput): string[] {
  const expected = new Set(input.facts.files.filter((file) => file.slice === input.slice).map((file) => file.path));
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const row of input.rows) {
    if (!expected.has(row.path)) problems.push(`${row.path}: not in slice ${input.slice}`);
    if (seen.has(row.path)) problems.push(`${row.path}: two rows`);
    seen.add(row.path);
    for (const problem of rowProblems(row, input)) problems.push(`${row.path}: ${problem}`);
  }
  for (const path of expected) if (!seen.has(path)) problems.push(`${path}: no row`);
  return problems;
}
