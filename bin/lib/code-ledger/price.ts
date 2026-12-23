/**
 * Price the ledger: what goes outright, what merging saves, and what each open
 * decision would free. Lines are counted once however many findings name them.
 */
import type { Cut, Decision, Facts, Row } from "./schema.js";
import { removableFor } from "./removable.js";

/** Non-blank line numbers, by path. */
type LineSet = Map<string, Set<number>>;

export interface PricedDecision {
  id: string;
  lines: number;
  testLines: number;
  /** Whole files. */
  files: string[];
  /** Passages in files that stay, as `path:from-to`. */
  cuts: string[];
  /** Kept files that import a removed one, and so must change first. */
  edits: string[];
}

export interface Prices {
  /** Whole files and passages with verdict `delete`. */
  deleteLines: number;
  /** Savings the merge findings claim. */
  mergeSaves: number;
  decisions: PricedDecision[];
  /** Everything the decisions cover, counted once. */
  decisionLines: number;
  decisionTestLines: number;
  /** `ask` findings that no decision covers. */
  other: { lines: number; findings: { at: string; lines: number; category: string; why: string }[] };
}

function numbersOf(text: string, range?: [number, number]): Set<number> {
  const [from, to] = range ?? [1, Infinity];
  const found = new Set<number>();
  for (const [index, line] of text.split("\n").entries()) {
    if (index + 1 >= from && index + 1 <= to && line.trim() !== "") found.add(index + 1);
  }
  return found;
}

function add(target: LineSet, params: { path: string; lines: Set<number> }): void {
  const known = target.get(params.path) ?? new Set<number>();
  target.set(params.path, new Set([...known, ...params.lines]));
}

const count = (set: LineSet): number => [...set.values()].reduce((sum, lines) => sum + lines.size, 0);

const isExcluded = (decision: Decision, path: string): boolean =>
  (decision.exclude ?? []).some((prefix) => path.startsWith(prefix));

function matches(decision: Decision, finding: { path: string; why?: string | undefined }): boolean {
  if (isExcluded(decision, finding.path)) return false;
  if (!(decision.paths ?? []).some((prefix) => finding.path.startsWith(prefix))) return false;
  const why = (finding.why ?? "").toLowerCase();
  return decision.whyHas === undefined || decision.whyHas.some((part) => why.includes(part.toLowerCase()));
}

const cutsOf = (row: Row, verdict: Cut["verdict"]): Cut[] => (row.cuts ?? []).filter((cut) => cut.verdict === verdict);

/** Paths a decision names that select nothing, so its price would be too low without a sign. */
export function idlePaths(decisions: Decision[], prices: Prices): string[] {
  const priced = new Map(prices.decisions.map((decision) => [decision.id, [...decision.files, ...decision.cuts]]));
  return decisions.flatMap((decision) =>
    (decision.paths ?? [])
      .filter((prefix) => priced.get(decision.id)?.some((at) => at.startsWith(prefix)) !== true)
      .map((prefix) => `decision ${decision.id}: no open finding under ${prefix}`),
  );
}

export function priceLedger(params: { rows: Row[]; facts: Facts; decisions: Decision[]; text: Map<string, string> }): Prices {
  const { rows, facts, decisions, text } = params;
  const linesIn = (path: string, range?: [number, number]): Set<number> => numbersOf(text.get(path) ?? "", range);
  const testsOf = (gone: ReadonlySet<string>): { path: string; lines: number }[] =>
    facts.tests.filter((test) => test.imports.length > 0 && test.imports.every((path) => gone.has(path)));

  const deleted: LineSet = new Map();
  let mergeSaves = 0;
  for (const row of rows) {
    if (row.verdict === "delete") add(deleted, { path: row.path, lines: linesIn(row.path) });
    if (row.verdict === "merge") mergeSaves += row.saves ?? 0;
    for (const cut of cutsOf(row, "delete")) add(deleted, { path: row.path, lines: linesIn(row.path, cut.lines) });
    for (const cut of cutsOf(row, "merge")) mergeSaves += cut.saves ?? 0;
  }

  const all: LineSet = new Map();
  const allFiles = new Set<string>();
  const priced = decisions.map((decision): PricedDecision => {
    const own: LineSet = new Map();
    const files = new Set(
      decision.features === undefined ? [] : removableFor({ removed: new Set(decision.features), rows, facts }).files,
    );
    for (const row of rows) if (row.verdict === "ask" && matches(decision, row)) files.add(row.path);
    for (const path of decision.include ?? []) files.add(path);
    for (const path of files) if (isExcluded(decision, path)) files.delete(path);
    for (const path of files) add(own, { path, lines: linesIn(path) });
    const cuts: string[] = [];
    for (const row of rows) {
      if (files.has(row.path)) continue;
      for (const cut of cutsOf(row, "ask")) {
        if (!matches(decision, { path: row.path, why: cut.why })) continue;
        add(own, { path: row.path, lines: linesIn(row.path, cut.lines) });
        cuts.push(`${row.path}:${cut.lines.join("-")}`);
      }
    }
    for (const [path, lines] of own) add(all, { path, lines });
    for (const path of files) allFiles.add(path);
    const testLines = testsOf(files).reduce((sum, test) => sum + test.lines, 0);
    const edits = new Set(facts.files.filter((file) => files.has(file.path)).flatMap((file) => file.importers));
    return {
      id: decision.id,
      lines: count(own),
      testLines,
      files: [...files].toSorted(),
      cuts,
      edits: [...edits].filter((path) => !files.has(path)).toSorted(),
    };
  });

  const findings = rows.flatMap((row) => {
    const whole = { at: row.path, set: linesIn(row.path), category: row.category, why: row.why };
    const parts = cutsOf(row, "ask").map((cut) => ({
      at: `${row.path}:${cut.lines.join("-")}`,
      set: linesIn(row.path, cut.lines),
      category: cut.category,
      why: cut.why,
    }));
    return [...(row.verdict === "ask" ? [whole] : []), ...parts]
      .filter((finding) => [...finding.set].some((line) => all.get(row.path)?.has(line) !== true))
      .map(({ at, set, category, why }) => ({ at, lines: set.size, category: category ?? "", why: why ?? "" }));
  });
  return {
    deleteLines: count(deleted),
    mergeSaves,
    decisions: priced.toSorted((a, b) => b.lines - a.lines),
    decisionLines: count(all),
    decisionTestLines: testsOf(allFiles).reduce((sum, test) => sum + test.lines, 0),
    other: {
      lines: findings.reduce((sum, finding) => sum + finding.lines, 0),
      findings: findings.toSorted((a, b) => b.lines - a.lines),
    },
  };
}
