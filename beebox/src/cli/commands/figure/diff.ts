/**
 * `bbx figure diff <before> <after>`: compare two kept `bbx figure run --out`
 * folders snapshot by snapshot (plan:figure-run-compare, Phase 2). Snapshots
 * are matched by their exact labels from each folder's `run.json`; a pair
 * that is not pixel-identical gets canvas-loop's diff views under
 * `_tmp/figure-diff/` (replaced by each diff).
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { diffStats, statsLine, writeDiff } from "@ianbicking/canvas-loop/headless";
import { FigureRunError } from "./run.js";
import { boxTmpProblem } from "./out-path.js";
import { readRunRecord, type RunRecord } from "./run-record.js";

export const DIFF_DIR = "_tmp/figure-diff";

export type PairResult =
  | { readonly label: string; readonly kind: "identical" }
  | { readonly label: string; readonly kind: "changed"; readonly line: string; readonly views: string; readonly aboveThreshold: number };

export interface FigureDiffResult {
  readonly pairs: readonly PairResult[];
  /** Labels only one run captured, or used on two different images in one run. */
  readonly unmatched: readonly string[];
}

/** Label → image file, for labels that name exactly one image in the run; the rest are reported as ambiguous. */
export function labelFiles(record: RunRecord): { files: Map<string, string>; ambiguous: string[] } {
  const seen = new Map<string, Set<string>>();
  for (const c of record.captures) {
    if (c.fallback) continue;
    for (const label of c.labels) seen.set(label, (seen.get(label) ?? new Set()).add(c.file));
  }
  const files = new Map<string, string>();
  const ambiguous: string[] = [];
  for (const [label, set] of seen) {
    const [only, ...more] = [...set];
    if (only !== undefined && more.length === 0) files.set(label, only);
    else ambiguous.push(label);
  }
  return { files, ambiguous };
}

/** A folder argument, box-relative or absolute, resolved inside the box. */
function insideBox(boxRoot: string, dir: string): string {
  const abs = path.resolve(boxRoot, dir);
  const rel = path.relative(boxRoot, abs);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) throw new FigureRunError({ detail: `${dir}: not a folder inside the box` });
  return abs;
}

async function loadRun(boxRoot: string, dir: string): Promise<{ abs: string; record: RunRecord }> {
  const abs = insideBox(boxRoot, dir);
  const diffs = path.join(boxRoot, DIFF_DIR);
  if (abs === diffs || abs.startsWith(`${diffs}${path.sep}`)) throw new FigureRunError({ detail: `${dir}: inside ${DIFF_DIR}/, which each diff replaces; compare two bbx figure run --out folders` });
  const read = await readRunRecord(abs);
  if ("problem" in read) throw new FigureRunError({ detail: `${dir}: ${read.problem}` });
  if (!read.ok) throw new FigureRunError({ detail: `${dir}: that run failed; compare two runs that finished without errors` });
  return { abs, record: read };
}

const slug = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "") || "label";

export async function figureDiff(a: { boxRoot: string; before: string; after: string }): Promise<FigureDiffResult> {
  const before = await loadRun(a.boxRoot, a.before);
  const after = await loadRun(a.boxRoot, a.after);
  const tmp = await boxTmpProblem(a.boxRoot);
  if (tmp !== null) throw new FigureRunError({ detail: tmp });
  const out = path.join(a.boxRoot, DIFF_DIR);
  await fs.rm(out, { recursive: true, force: true });
  const was = labelFiles(before.record);
  const now = labelFiles(after.record);
  const unmatched = [
    ...was.ambiguous.map((l) => `"${l}": on more than one image in ${a.before}`),
    ...now.ambiguous.map((l) => `"${l}": on more than one image in ${a.after}`),
    ...[...was.files.keys()].filter((l) => !now.files.has(l) && !now.ambiguous.includes(l)).map((l) => `"${l}": only in ${a.before}`),
    ...[...now.files.keys()].filter((l) => !was.files.has(l) && !was.ambiguous.includes(l)).map((l) => `"${l}": only in ${a.after}`),
  ];
  const pairs: PairResult[] = [];
  const used = new Set<string>();
  for (const [label, wasFile] of was.files) {
    const nowFile = now.files.get(label);
    if (nowFile === undefined) continue;
    const pa = path.join(before.abs, wasFile);
    const pb = path.join(after.abs, nowFile);
    const stats = await diffStats(pa, pb);
    if (stats.identical) {
      pairs.push({ label, kind: "identical" });
      continue;
    }
    let name = slug(label);
    for (let i = 2; used.has(name); i++) name = `${slug(label)}-${String(i)}`;
    used.add(name);
    await writeDiff(pa, { after: pb, outDir: path.join(out, name) });
    pairs.push({ label, kind: "changed", line: stats.changed === 0 ? `0 px above the threshold, but not pixel-identical (mean channel delta ${stats.meanDelta.toFixed(2)})` : statsLine(stats), views: path.join(DIFF_DIR, name), aboveThreshold: stats.changed });
  }
  return { pairs, unmatched };
}
