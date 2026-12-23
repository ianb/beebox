/** Measure every surveyed file: size, callers, reach, test-only exports, history. */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { z } from "zod";
import { scanPackage } from "../../../beebox/src/dev/layout/scan/package/scan.js";
import type { ImportEdge } from "../../../beebox/src/dev/layout/model.js";
import { git } from "../git.js";
import { PathIndex, reachOf } from "./reach.js";
import type { Facts, FileFacts, Reach, Slices, TestFacts } from "./schema.js";
import { isTest, placeFile } from "./slices.js";
import { readHistory, readSnapshot, type Snapshot } from "./snapshot.js";

/** Package roots whose imports are read. `bin` and `schedules` call into beebox. */
const SCANNED_ROOTS = ["beebox", "beebox/src/frontend", "beebox/pub-worker", "bin", "schedules", "workstreams-app", "feedback-review"];

const APP_SEEDS = ["beebox/src/webapp/server-main.ts", "beebox/src/frontend/index.html", "beebox/pub-worker/src/index.ts"];
const CLI_SEEDS = ["beebox/src/cli/entry/run.ts", "beebox/bin/bbx"];

class DirtyTreeError extends Error {
  readonly paths: string[];
  constructor(paths: string[]) {
    super("surveyed files differ from the recorded commit; facts would describe neither");
    this.name = "DirtyTreeError";
    this.paths = paths;
  }
}

class EmptyKnipReportError extends Error {
  constructor() {
    super("knip without tests reported nothing; its config no longer turns the tests off");
    this.name = "EmptyKnipReportError";
  }
}

export function countLines(text: string): number {
  return text.split("\n").filter((line) => line.trim() !== "").length;
}

function requireCleanTree(params: { repoRoot: string; config: Slices }): void {
  const { repoRoot, config } = params;
  const changed = git(["diff", "--name-only", config.commit, "--", config.root], { cwd: repoRoot, onError: "throw" })
    .split("\n")
    .filter((path) => path !== "" && !path.startsWith(`${config.root}/docs/`));
  if (changed.length > 0) throw new DirtyTreeError(changed);
}

async function importEdges(repoRoot: string): Promise<Map<string, ImportEdge[]>> {
  const edges = new Map<string, ImportEdge[]>();
  for (const packageRoot of SCANNED_ROOTS) {
    const layout = await scanPackage({ repoRoot, packageRoot });
    for (const file of layout.files.values()) {
      if (file.kind === "module" || file.kind === "test") edges.set(file.path, file.imports);
    }
  }
  return edges;
}

/** Files whose text can name another file to run, bundle or configure it. */
function canName(path: string): boolean {
  if (/(?:^|\/)(?:docs|issues|research|node_modules)\//.test(path)) return false;
  if (/\.(?:md|markdown|jsonl|lock|css|svg|html)$/.test(path)) return path.endsWith("index.html");
  return !path.startsWith("dev/") && !path.endsWith("pnpm-lock.yaml") && !path.includes("/fixtures/");
}

function namedEdges(snapshot: Snapshot): Map<string, Set<string>> {
  const index = new PathIndex(snapshot.paths);
  const named = new Map<string, Set<string>>();
  for (const [path, text] of snapshot.text) {
    if (canName(path)) named.set(path, index.namedIn(path, text));
  }
  return named;
}

const knipReportSchema = z.object({
  issues: z.array(
    z.object({ file: z.string(), exports: z.array(z.object({ name: z.string(), line: z.number() })).optional() }),
  ),
});

type UnusedExport = Pick<FileFacts["testOnlyExports"][number], "name" | "line">;

/** knip with the test runners' own entries turned off: what only tests import. */
function testOnlyExports(repoRoot: string): Map<string, UnusedExport[]> {
  const result = spawnSync(
    join(repoRoot, "node_modules/.bin/knip"),
    ["-c", "bin/lib/code-ledger/knip.production.ts", "--no-exit-code", "--reporter", "json", "--include", "exports"],
    { cwd: repoRoot, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  const report = knipReportSchema.parse(JSON.parse(result.stdout));
  if (report.issues.length === 0) throw new EmptyKnipReportError();
  return new Map(report.issues.map((issue) => [issue.file, issue.exports ?? []]));
}

function seedsOf(snapshot: Snapshot): Record<Reach, string[]> {
  const under = (...prefixes: string[]): string[] =>
    snapshot.paths.filter((path) => prefixes.some((prefix) => path.startsWith(prefix)) && !isTest(path) && !path.includes("/test/"));
  return {
    // Plugin views are bundled from a directory listing, so nothing names them.
    app: [
      ...APP_SEEDS,
      ...snapshot.paths.filter((path) => /^beebox\/src\/plugins\/[^/]+\/view\.tsx$/.test(path)),
      ...under("beebox/src/exports/", "beebox/src/frontend/src/exports/", "beebox/src/frontend/public/"),
    ],
    cli: CLI_SEEDS,
    deploy: under("beebox/deploy/", "beebox/docker/", ".husky/", ".github/"),
    dev: ["package.json", "beebox/package.json", "beebox/src/frontend/package.json", "beebox/src/frontend/vite.config.ts", ...under("bin/", "schedules/", "workstreams-app/", ".claude/", "feedback-review/")],
    test: snapshot.paths.filter((path) => isTest(path)),
  };
}

function usedInFile(text: string, name: string): boolean {
  return text.split(/[^\w$]+/).filter((word) => word === name).length > 1;
}

type Links = Map<string, Set<string>>;

function link(map: Links, edge: { key: string; value: string }): void {
  map.set(edge.key, (map.get(edge.key) ?? new Set()).add(edge.value));
}

/** Import edges and name edges together, with each direction indexed. */
function connect(params: { imports: Map<string, ImportEdge[]>; named: Links }): { edges: Links; importers: Links; namers: Links } {
  const edges: Links = new Map();
  const importers: Links = new Map();
  const namers: Links = new Map();
  for (const [path, list] of params.imports) {
    for (const { target } of list) {
      if (target === null || target === path) continue;
      link(edges, { key: path, value: target });
      link(importers, { key: target, value: path });
    }
  }
  for (const [path, targets] of params.named) {
    for (const target of targets) {
      if (importers.get(target)?.has(path) === true) continue;
      link(edges, { key: path, value: target });
      link(namers, { key: target, value: path });
    }
  }
  return { edges, importers, namers };
}

const isTestSide = (path: string): boolean => isTest(path) || /(?:^|\/)test\//.test(path);

export async function collectFacts(params: { repoRoot: string; config: Slices }): Promise<{ facts: Facts; problems: string[] }> {
  const { repoRoot, config } = params;
  requireCleanTree(params);
  const snapshot = readSnapshot({ repoRoot, commit: config.commit });
  const { edges, importers, namers } = connect({ imports: await importEdges(repoRoot), named: namedEdges(snapshot) });
  const history = readHistory({ repoRoot, commit: config.commit, root: config.root });
  const testOnly = testOnlyExports(repoRoot);
  const reach = reachOf({ graph: { edges }, seeds: seedsOf(snapshot) });

  const measure = (path: string, slice: string): FileFacts => {
    const text = snapshot.text.get(path) ?? "";
    const callers = [...(importers.get(path) ?? [])].toSorted();
    return {
      path,
      slice,
      lines: countLines(text),
      importers: callers.filter((caller) => !isTestSide(caller)),
      testImporters: callers.filter(isTestSide).length,
      namedBy: [...(namers.get(path) ?? [])].filter((namer) => !isTestSide(namer)).toSorted(),
      reach: reach.get(path) ?? [],
      testOnlyExports: (testOnly.get(path) ?? []).map(({ name, line }) => ({ name, line, inFile: usedInFile(text, name) })),
      ...(history.get(path) ?? { created: "", lastChange: "", commits: 0 }),
    };
  };

  const files: FileFacts[] = [];
  const tests: TestFacts[] = [];
  const problems: string[] = [];
  const excluded = new Map<string, { files: number; lines: number }>();
  for (const path of snapshot.paths.filter((candidate) => candidate.startsWith(`${config.root}/`))) {
    const placement = placeFile(path, config);
    const lines = countLines(snapshot.text.get(path) ?? "");
    if (placement.kind === "slice") files.push(measure(path, placement.slice));
    if (placement.kind === "problem") problems.push(`${path}: ${placement.problem}`);
    if (placement.kind === "excluded") {
      const total = excluded.get(placement.reason) ?? { files: 0, lines: 0 };
      excluded.set(placement.reason, { files: total.files + 1, lines: total.lines + lines });
    }
    if (placement.kind === "test") {
      const targets = [...(edges.get(path) ?? [])].filter((target) => target.startsWith(config.root) && !isTestSide(target));
      tests.push({ path, lines, imports: targets.toSorted() });
    }
  }
  const commitDate = git(["show", "-s", "--format=%as", config.commit], { cwd: repoRoot, onError: "throw" });
  return {
    facts: { commit: config.commit, commitDate, excluded: [...excluded].map(([reason, total]) => ({ reason, ...total })), files, tests },
    problems,
  };
}
