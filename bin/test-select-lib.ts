/**
 * Which tests a change calls for — the pure half.
 *
 *   selected = spawnEdges ∪ graph.unresolved ∪ changedTests ∪ implicated
 *
 * and nothing else. There is no escape to the full suite: an unaccounted
 * changed path contributes nothing, and an empty selection is the honest
 * statement that no test imports what changed. That inversion is the
 * 2026-08-25 revision of plan:change-based-test-selection
 * (mechanism B), which replaced Track 2's `FULL` fallback after sixteen days of
 * ledger data found no case of a full run catching an unimplicated bug.
 *
 * Everything here is repo-relative, the graph's own vocabulary. The CLI
 * (test-select.ts) strips the package prefix at print time, because that is
 * what tap wants.
 */

import { implicatedTests, scopedChanges, type TestGraph } from "./test-graph-query.js";

export interface Selection {
  /** Repo-relative test entrypoints to run, sorted. */
  selected: string[];
  /** The graph's opinion alone — recorded by the ledger, never the whole answer. */
  implicated: string[];
  /** The changed paths that could affect this suite at all. */
  scoped: string[];
  /**
   * Why each selected test was selected, grouped: the changed path that
   * reached it, or a category. Largest group first. A test reached by two
   * paths is in both groups, so the counts can sum past `selected.length`.
   */
  reasons: { reason: string; tests: string[] }[];
}

/** The reason for a selected test that is itself among the changed paths. */
export const CHANGED_TEST_REASON = "the test itself changed";
/** The reason for an entrypoint in `graph.unresolved`, selected on every change. */
const UNRESOLVED_REASON = "graph cannot resolve its imports (always runs)";

/** The reasons, largest group first; ties by reason text. */
function groupReasons(why: Map<string, Set<string>>, selected: Set<string>): Selection["reasons"] {
  const groups = new Map<string, string[]>();
  for (const [test, reasons] of why) {
    if (!selected.has(test)) continue;
    for (const reason of reasons) groups.set(reason, [...(groups.get(reason) ?? []), test]);
  }
  return [...groups]
    .map(([reason, tests]) => ({ reason, tests: tests.toSorted() }))
    .toSorted((a, b) => b.tests.length - a.tests.length || a.reason.localeCompare(b.reason));
}

/**
 * One line naming the largest reason groups, for a summary that cannot list
 * every test: `547 imports beebox/src/x.ts; 12 graph cannot resolve …`.
 */
export function reasonSummary(reasons: Selection["reasons"], limit: number): string {
  const shown = reasons.slice(0, limit).map((group) => `${String(group.tests.length)} ${group.reason}`);
  const rest = reasons.length - shown.length;
  return [...shown, ...(rest > 0 ? [`${String(rest)} more reason${rest === 1 ? "" : "s"}`] : [])].join("; ");
}

export function selectTests(input: {
  graph: TestGraph;
  changed: string[];
  /**
   * Spawner edges: test -> the source refs its CHILD process touches, from
   * {@link spawnerEdges}. Each ref is an extra edge, so a spawner is selected
   * only when the change matches one of them.
   */
  spawnEdges?: Map<string, Set<string>>;
  /**
   * The repo files bundled into `dist/cli.mjs` (test-cli-bundle.ts's
   * `cliBundleInputs`). Null/absent means unknown, and a `dist/cli.mjs` ref
   * then matches any `beebox/src/` change — fail open, since the bundle
   * is a superset of no-one-knows-what.
   */
  cliBundleInputs?: Set<string> | null;
  /**
   * Careful-tier files, which run in the batched exclusive run instead
   * (mechanism C). A changed test still runs: the exclusion is about not
   * paying for a flaky neighbor, not about skipping the test you just edited.
   */
  exclude?: Iterable<string>;
}): Selection {
  const { graph } = input;
  const scoped = scopedChanges(input.changed);
  const scopedSet = new Set(scoped);
  const implicated = implicatedTests({ graph, changed: input.changed });

  // `bin/` is outside `scopedChanges`, but root tests (`bin/test/…`) are
  // graph entrypoints and may import `bin/` files, so both are read here.
  const binChanged = input.changed.filter((path) => path.startsWith("bin/"));
  const binImporters = [...graph.tests]
    .filter(([entry, deps]) => binChanged.some((path) => path === entry || deps.has(path)))
    .map(([entry]) => entry);
  const changedTests = scoped.filter((path) => graph.tests.has(path) || graph.unresolved.has(path));
  // Spawner edges stand in for import edges the graph cannot see, and are read
  // exactly like them: a spawner runs when the change matches one of ITS refs,
  // not whenever anything in this suite's territory moved (plan revision
  // 2026-08-25, mechanism B — `alwaysRun` was a set, it is now edges).
  const spawners = matchedSpawners({
    edges: input.spawnEdges,
    scopedSet,
    changed: input.changed,
    cliBundleInputs: input.cliBundleInputs ?? null,
  });
  const selected = new Set<string>([
    ...spawners.keys(),
    ...graph.unresolved,
    ...changedTests,
    ...implicated,
    ...binImporters,
  ]);
  for (const path of input.exclude ?? []) {
    if (!scopedSet.has(path)) selected.delete(path);
  }

  return {
    selected: [...selected].toSorted(),
    implicated: [...implicated].toSorted(),
    scoped,
    reasons: groupReasons(
      whySelected({ graph, reachable: [...scoped, ...binChanged], spawners, spawnEdges: input.spawnEdges }),
      selected,
    ),
  };
}

/**
 * Test -> the reasons it is selected. Mirrors the union in
 * {@link selectTests}: a changed test, an import of a changed path (scoped or
 * `bin/`), a spawner whose ref a changed path matches, an unresolved entry.
 */
function whySelected(input: {
  graph: TestGraph;
  /** Changed paths an import or a changed test can match. */
  reachable: string[];
  spawners: Map<string, string[]>;
  spawnEdges: Map<string, Set<string>> | undefined;
}): Map<string, Set<string>> {
  const why = new Map<string, Set<string>>();
  const add = (test: string, reason: string): void => {
    why.set(test, (why.get(test) ?? new Set()).add(reason));
  };
  const reachable = new Set(input.reachable);
  for (const [entry, deps] of input.graph.tests) {
    if (reachable.has(entry)) add(entry, CHANGED_TEST_REASON);
    // A graph entry's deps can include the entry itself; that is "changed", not an import.
    for (const path of reachable) if (path !== entry && deps.has(path)) add(entry, `imports ${path}`);
  }
  for (const entry of input.graph.unresolved) {
    add(entry, UNRESOLVED_REASON);
    if (reachable.has(entry)) add(entry, CHANGED_TEST_REASON);
  }
  for (const [entry, paths] of input.spawners) {
    const refs = input.spawnEdges?.get(entry) ?? new Set<string>();
    const deps = input.graph.tests.get(entry);
    // An imported path already has its import reason; the spawn reason would repeat it.
    for (const path of paths) if (deps?.has(path) !== true) add(entry, spawnReason(path, refs));
  }
  return why;
}

/**
 * A `bin/` path matches by unit, so only a ref naming the path itself shows
 * the child runs it; a source path matches a ref by its tail, which does.
 */
function spawnReason(path: string, refs: Set<string>): string {
  const unit = binUnit(path);
  if (unit === null || refs.has(path)) return `spawns a child that runs ${path}`;
  // A shared-unit change matches every bin/ spawner without evidence that this one sources it.
  if (BIN_SHARED_UNITS.has(unit)) return `spawns a bin/ script, which may source ${path}`;
  return `spawns a bin/${unit} script; ${path} is in that unit`;
}

// ── spawner edges: the imports the graph cannot see ─────────────────────────

/**
 * A spawn of some kind. Track 3c: a test that runs source in a CHILD process
 * has no import edge to it, so no change to that source ever selects it —
 * `test/frontend/trpc-directory-resolution.test.ts` spawns twelve children
 * importing frontend source and is the regression test for the TSX loader
 * flake.
 */
const SPAWN_CALL = /\b(?:spawnSync|spawn|execFileSync|execFile|execa|fork\()|\bexec\(/;

/** A string literal naming repo source, or the bundled CLI a test may exec. */
const SOURCE_LITERAL =
  /(["'`])([^\n"'`]*?(?:src\/[\w./-]+\.(?:ts|tsx|mjs|js|jsx)|dist\/cli\.mjs)[^\n"'`]*?)\1/g;

/**
 * An import/export statement's specifier is not a spawn argument.
 *
 * Dropping these lines before looking for literals is what keeps the heuristic
 * usable: without it, every ordinary import in a file that happens to spawn
 * something reads as a child's target, and the real suite produced 71
 * spawner entrypoints instead of 10. A type-only import is the sharp case —
 * it leaves no graph edge, so it looks exactly like an uncovered reference.
 */
const IMPORT_LINE = /^\s*(?:import|export)\b[^\n]*?(?:from\s*)?["'][^"']+["']/;

/**
 * A `bin/<name>` path inside a string literal: a script a test runs, or a file
 * it reads from `bin/`. The lookbehinds drop `node_modules/.bin/…`,
 * `beebox/bin/…` (the package's own `bin/`, not the monorepo's) and the system
 * `/bin/sh`, `/usr/bin/env`, `/usr/local/bin/…`.
 */
const BIN_LITERAL = /(["'`])([^\n"'`]*?)\1/g;
const BIN_PATH = /(?<![\w.-])(?<!beebox\/)(?<!(?:^|[\s!])\/)(?<!\/usr\/)(?<!\/local\/)bin\/([\w.-]+(?:\/[\w./-]*)?)/g;

/**
 * Directories under `bin/` whose code scripts `source` or import, so a change
 * there can alter any script's behavior. Selects every `bin/` spawner.
 * `assets/`, `docs/` and `test/` are data, prose and tests, not sourced code.
 */
export const BIN_SHARED_UNITS: ReadonlySet<string> = new Set(["lib"]);

/**
 * The unit of a path under `bin/` (a script, or a script's own directory): its
 * first segment, without a file extension. `bin/workstreams` is `workstreams`,
 * `bin/schedules/x.ts` is `schedules`, `bin/test-select.ts` is `test-select`.
 */
export function binUnit(path: string): string | null {
  const match = /^bin\/([^/]+)/.exec(path);
  const segment = match?.[1];
  if (segment === undefined) return null;
  const unit = segment.replace(/\.[\dA-Za-z]+$/, "");
  return unit === "" ? null : unit;
}

/** The units a change touches. Root tests (`bin/test/`) are tests, not units. */
export function changedBinUnits(changed: string[]): Set<string> {
  const units = new Set<string>();
  for (const path of changed) {
    const unit = binUnit(path);
    if (unit !== null && unit !== "test") units.add(unit);
  }
  return units;
}

/** The build artifact a test execs instead of importing the CLI. */
const CLI_BUNDLE = "dist/cli.mjs";

/** Source paths a file appears to hand to a child process. */
export function spawnedSourceRefs(source: string): string[] {
  const body = source
    .split("\n")
    .filter((line) => !IMPORT_LINE.test(line))
    .join("\n");
  if (!SPAWN_CALL.test(body)) return [];
  const refs = new Set([...body.matchAll(SOURCE_LITERAL)].map((match) => match[2] ?? ""));
  for (const literal of body.matchAll(BIN_LITERAL)) {
    for (const bin of (literal[2] ?? "").matchAll(BIN_PATH)) refs.add(`bin/${bin[1] ?? ""}`);
  }
  return [...refs];
}

/**
 * Test -> the source refs its child processes touch. Each is an extra edge for {@link selectTests}, so a spawner is
 * selected by a change to what it spawns and by nothing else. (Until the
 * 2026-08-25 revision these were an `alwaysRun` SET, which cost ~10 files and
 * ~35s on every selected run whatever the change was.)
 *
 * An entrypoint contributes a ref when it — or a `test/helpers/**` module it
 * imports — hands a child process a path to repo source, or the built
 * `dist/cli.mjs` (a build artifact, in no graph, so a change to the sources it
 * bundles can never point at it).
 *
 * Helpers are read through the graph rather than globbed so a spawner is
 * attributed to the tests that actually use it. Refs are compared by path tail
 * without extension, because a NodeNext specifier says `.js` where the file on
 * disk says `.ts`.
 *
 * A ref is kept even when the test also imports a file with the same tail:
 * the tail match cannot tell `src/worker.ts` from
 * `test/fixtures/src/worker.ts`, and dropping the ref would hide a change to
 * the spawned script. A change the test imports anyway is already selected,
 * and {@link whySelected} gives it the import reason only.
 */
export function spawnerEdges(input: {
  graph: TestGraph;
  /** Reads a repo-relative path; null when it cannot be read. */
  readFile: (path: string) => string | null;
}): Map<string, Set<string>> {
  const edges = new Map<string, Set<string>>();
  for (const [entry, deps] of input.graph.tests) {
    const sources = [entry, ...[...deps].filter((dep) => dep.includes("/test/helpers/"))];
    const refs = new Set<string>();
    for (const path of sources) {
      const contents = input.readFile(path);
      if (contents === null) continue;
      for (const ref of spawnedSourceRefs(contents)) {
        refs.add(ref);
      }
    }
    if (refs.size > 0) edges.set(entry, refs);
  }
  return edges;
}

/**
 * The spawners whose refs a changed path matches, each with the changed paths
 * that match. Matching one path at a time gives the same set as matching all
 * of them at once: every clause of {@link refMatchesChange} is an "any path".
 */
function matchedSpawners(input: {
  edges: Map<string, Set<string>> | undefined;
  scopedSet: Set<string>;
  changed: string[];
  cliBundleInputs: Set<string> | null;
}): Map<string, string[]> {
  const matched = new Map<string, string[]>();
  for (const [entry, refs] of input.edges ?? []) {
    const paths = input.changed.filter((path) =>
      [...refs].some((ref) =>
        refMatchesChange({
          ref,
          scoped: input.scopedSet.has(path) ? [path] : [],
          binUnits: changedBinUnits([path]),
          cliBundleInputs: input.cliBundleInputs,
        }),
      ),
    );
    if (paths.length > 0) matched.set(entry, paths);
  }
  return matched;
}

/**
 * Whether a changed path is one of the sources bundled into `dist/cli.mjs`.
 *
 * `src/scripts/build-cli/build/bundle.ts` bundles `src/cli/entry/run.ts` transitively, so the real
 * input set is most of `src/` — not `src/cli/**`, which would cover 100 of the
 * 932 files esbuild actually reads. The caller computes the true set; without
 * it we fail open on `src/`, the smallest honest superset.
 */
function isCliBundleInput(path: string, inputs: Set<string> | null): boolean {
  if (inputs === null) return path.startsWith("beebox/src/");
  return inputs.has(path);
}

export function refMatchesChange(input: {
  ref: string;
  scoped: string[];
  /** Units of changed `bin/` paths, from {@link changedBinUnits}. */
  binUnits?: Set<string>;
  cliBundleInputs: Set<string> | null;
}): boolean {
  const { ref, scoped } = input;
  if (ref.startsWith("bin/")) {
    // A `bin/` ref matches by unit; a change to shared code matches every one.
    const units = input.binUnits ?? new Set<string>();
    const unit = binUnit(ref);
    return unit !== null && (units.has(unit) || [...units].some((u) => BIN_SHARED_UNITS.has(u)));
  }  if (ref.includes(CLI_BUNDLE)) {
    return scoped.some((path) => isCliBundleInput(path, input.cliBundleInputs));
  }
  const tail = stripExtension(ref.replace(/^(?:\.\.?\/)+/, ""));
  if (tail === "") return false;
  return scoped.some((path) => stripExtension(path).endsWith(tail));
}

function stripExtension(path: string): string {
  return path.replace(/\.(?:ts|tsx|mjs|js|jsx)$/, "");
}
