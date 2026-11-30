/**
 * `bbx figure diff <before> <after>`: compare two kept `bbx figure run --out`
 * folders snapshot by snapshot (plan:figure-run-compare, Phase 2). Snapshots
 * are matched by their exact labels from each folder's `run.json`; a pair
 * that is not pixel-identical gets canvas-loop's diff views under
 * `_tmp/figure-diff/` (replaced by each diff).
 */
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { diffStats, statsLine, writeDiff } from "@ianbicking/canvas-loop/headless";
import { FigureRunError } from "./run.js";
import { errnoCode } from "../../../shared/error-guards.js";
import { boxTmpProblem, STAGING_PREFIX } from "./out-path.js";
import { publishOutput } from "./run-job.js";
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

/**
 * Label → image file, for labels the run took once; a label taken on two
 * frames is ambiguous even when both frames reused one image. Two labels on
 * one image both match.
 */
export function labelFiles(record: RunRecord): { files: Map<string, string>; ambiguous: string[] } {
  const seen = new Map<string, string[]>();
  for (const c of record.captures) {
    if (c.fallback) continue;
    for (const label of c.labels) seen.set(label, [...(seen.get(label) ?? []), c.file]);
  }
  const files = new Map<string, string>();
  const ambiguous: string[] = [];
  for (const [label, list] of seen) {
    const [only, ...more] = list;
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

/** `p` with symlinks followed as far as it exists: a folder named another way is still that folder. */
async function realish(p: string): Promise<string> {
  return fs.realpath(p).catch(async (error: unknown) => {
    if (errnoCode(error) !== "ENOENT") throw error;
    return path.join(await realish(path.dirname(p)), path.basename(p));
  });
}

const within = (p: string, dir: string): boolean => {
  const rel = path.relative(dir.toLowerCase(), p.toLowerCase());
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/** A run folder's record, checked complete: a transcript and every image it lists. */
async function loadRun(boxRoot: string, dir: string): Promise<{ abs: string; record: RunRecord }> {
  const abs = insideBox(boxRoot, dir);
  // Compared after symlinks and without case (a macOS box's file system ignores it): the diff replaces that folder.
  if (within(await realish(abs), await realish(path.join(boxRoot, DIFF_DIR)))) throw new FigureRunError({ detail: `${dir}: inside ${DIFF_DIR}/, which each diff replaces; compare two bbx figure run --out folders` });
  const read = await readRunRecord(abs);
  if ("problem" in read) throw new FigureRunError({ detail: `${dir}: ${read.problem}` });
  if (!read.ok) throw new FigureRunError({ detail: `${dir}: that run failed; compare two runs that finished without errors` });
  const missing = [];
  for (const file of ["transcript.md", ...new Set(read.captures.map((c) => c.file))]) if (!existsSync(path.join(abs, file))) missing.push(file);
  if (missing.length > 0) throw new FigureRunError({ detail: `${dir}: incomplete, missing ${missing.join(", ")}; run it again with --out` });
  return { abs, record: read };
}

const slug = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "") || "label";

export async function figureDiff(a: { boxRoot: string; before: string; after: string }): Promise<FigureDiffResult> {
  const before = await loadRun(a.boxRoot, a.before);
  const after = await loadRun(a.boxRoot, a.after);
  const tmp = await boxTmpProblem(a.boxRoot);
  if (tmp !== null) throw new FigureRunError({ detail: tmp });
  const was = labelFiles(before.record);
  const now = labelFiles(after.record);
  const unmatched = [
    ...was.ambiguous.map((l) => `"${l}": on more than one frame in ${a.before}`),
    ...now.ambiguous.map((l) => `"${l}": on more than one frame in ${a.after}`),
    ...[...was.files.keys()].filter((l) => !now.files.has(l) && !now.ambiguous.includes(l)).map((l) => `"${l}": only in ${a.before}`),
    ...[...now.files.keys()].filter((l) => !was.files.has(l) && !was.ambiguous.includes(l)).map((l) => `"${l}": only in ${a.after}`),
  ];
  const pairs: PairResult[] = [];
  // Views go to a private staging folder, published whole at the end: a diff that fails keeps the previous views, and two diffs at once never mix.
  const out = await fs.mkdtemp(path.join(a.boxRoot, "_tmp", STAGING_PREFIX));
  try {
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
      pairs.push({ label, kind: "changed", line: statsLine(stats), views: path.join(DIFF_DIR, name), aboveThreshold: stats.changed });
    }
    await publishOutput(out, path.join(a.boxRoot, DIFF_DIR));
  } finally {
    await fs.rm(out, { recursive: true, force: true });
  }
  return { pairs, unmatched };
}
