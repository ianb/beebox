#!/usr/bin/env node --import tsx
/**
 * `pnpm layout-check`: report every breach of the file-layout rules
 * (plan:file-layout) in one or more package roots.
 *
 *   --root <pkg>   package root, repo-relative; repeatable. Default: every
 *                  package root in the repo that has a `src/` directory.
 *   --summary      counts per rule and area instead of every finding.
 *   --report       exit 0 even with findings (move-window rollout only).
 *   --explain <dir>  print one directory's unit graph (rule 5): entries and
 *                  why, exclusive helpers, and the imports inside each unit.
 *
 * Prints nothing and exits 0 when the tree is clean. There is no changed-
 * files mode: a staged change in one directory can create a finding in
 * another (a new importer makes a parent's helper movable), and the whole
 * repo scans in a few seconds.
 */
import { dirname, resolve } from "node:path";
import { defaultRoots, IMPORTER_TREES } from "./default-roots.js";
import type { Finding } from "../../model.js";
import { scanOutsideImporters, scanPackage } from "../../scan/package/scan.js";
import { renderFindings, renderSummary } from "./report.js";
import { layoutRules } from "../rules.js";
import { explainDirectory } from "../rules/units.js";

class MissingRootValueError extends Error {
  constructor() {
    super("--root needs a package root");
    this.name = "MissingRootValueError";
  }
}

class MissingExplainValueError extends Error {
  constructor() {
    super("--explain needs a repo-relative directory");
    this.name = "MissingExplainValueError";
  }
}

class NoPackageRootError extends Error {
  readonly dir: string;
  constructor(dir: string) {
    super(`--explain: no package root contains ${dir}; give a repo-root-relative path such as beebox/src/core`);
    this.name = "NoPackageRootError";
    this.dir = dir;
  }
}

class UnknownArgumentError extends Error {
  readonly argument: string;
  constructor(argument: string) {
    super("unknown argument; expected --root <pkg>, --summary, --report, or --explain <dir>");
    this.name = "UnknownArgumentError";
    this.argument = argument;
  }
}

interface Args {
  roots: string[];
  summary: boolean;
  report: boolean;
  explain: string | null;
}

const trimSlashes = (value: string): string => value.replace(/\/+$/, "");

function parseArgs(argv: string[]): Args {
  const args: Args = { roots: [], summary: false, report: false, explain: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root") {
      const value = argv[++i];
      if (value === undefined) throw new MissingRootValueError();
      args.roots.push(trimSlashes(value));
    } else if (arg === "--explain") {
      const value = argv[++i];
      if (value === undefined) throw new MissingExplainValueError();
      args.explain = trimSlashes(value);
    } else if (arg === "--summary") args.summary = true;
    else if (arg === "--report") args.report = true;
    else throw new UnknownArgumentError(String(arg));
  }
  return args;
}

const REPO_ROOT = resolve(dirname(new URL(import.meta.url).pathname), "../../../../../..");

type OutsideImporters = Awaited<ReturnType<typeof scanOutsideImporters>>;

async function checkRoot(root: string, outsideImporters: OutsideImporters): Promise<Finding[]> {
  const layout = await scanPackage({ repoRoot: REPO_ROOT, packageRoot: root, outsideImporters });
  const findings: Finding[] = [...layout.scanFindings];
  for (const rule of layoutRules.list) findings.push(...rule.check(layout));
  return findings;
}

/** The deepest root containing `dir`; nested packages are roots of their own. */
function rootOf(roots: string[], dir: string): string {
  const containing = roots.filter((root) => dir === root || dir.startsWith(`${root}/`));
  const deepest = containing.toSorted((a, b) => b.length - a.length)[0];
  if (deepest === undefined) throw new NoPackageRootError(dir);
  return deepest;
}

/** Package roots whose files are another repository's, copied at a pinned commit. */
const PINNED_COPIES: ReadonlySet<string> = new Set(["dapple"]);

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const allRoots = defaultRoots(REPO_ROOT);
  const roots = args.roots.length > 0 ? args.roots : allRoots;
  // Every root and script tree, even under --root: any of them can import the checked package.
  const outsideImporters = await scanOutsideImporters({ repoRoot: REPO_ROOT, trees: [...allRoots, ...IMPORTER_TREES] });
  if (args.explain !== null) {
    const layout = await scanPackage({ repoRoot: REPO_ROOT, packageRoot: rootOf(roots, args.explain), outsideImporters });
    console.log(explainDirectory(layout, args.explain).join("\n"));
    return;
  }
  let total = 0;
  // A pinned copy of another repository cannot be changed here (bin/dapple-pin-check.ts), so the
  // default run does not check it; naming it as a root, or --explain, still does.
  const checked = args.roots.length > 0 ? roots : roots.filter((root) => !PINNED_COPIES.has(root));
  for (const root of checked) {
    const findings = await checkRoot(root, outsideImporters);
    if (findings.length === 0) continue;
    total += findings.length;
    console.log(`layout-check: ${findings.length} findings in ${root}`);
    console.log(args.summary ? renderSummary({ findings, root }) : renderFindings(findings));
  }
  if (total > 0 && !args.report) process.exitCode = 1;
}

await main();
