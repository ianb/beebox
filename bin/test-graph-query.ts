/**
 * The shape of the derived test->source import graph, and the pure questions
 * asked of it.
 *
 * Separate from the esbuild pass that produces it (test-graph.ts) because
 * these are the parts the selector reasons about, and they should be testable
 * without building anything.
 */

export interface TestGraph {
  /** repo-relative test entrypoint -> repo-relative files it transitively imports */
  tests: Map<string, Set<string>>;
  /** every repo file appearing anywhere in the graph */
  universe: Set<string>;
  /** entrypoints esbuild could not fully resolve — callers must always run these */
  unresolved: Set<string>;
  /** how many specifiers had more than one candidate (all were kept as edges) */
  ambiguousEdges: number;
  buildMs: number;
  /** true when this graph came from the content-keyed cache rather than esbuild */
  cached: boolean;
}

/**
 * The changed paths that could conceivably affect the beebox suite.
 *
 * Everything else — `issues/`, `bin/`, `ios-app/`, `research/`, root docs — is
 * outside this suite's concern entirely; `/finish` already routes those to
 * their own verification (`.claude/agents/finish.md:184-196`).
 *
 * `bin/` is out of THIS function's scope but not out of selection: scripts
 * there are matched by unit through spawn edges (see `refMatchesChange` in
 * test-select-lib.ts), not through import scoping.
 *
 * Prose markdown inside the package is also out, and that one is load-bearing
 * rather than obvious. It is safe because no test in the suite reads the
 * repository's own prose — real-doc validation is `doc-check`, a pre-commit
 * hook outside tap.
 */
export function scopedChanges(changed: string[]): string[] {
  return changed.filter((path) => {
    const inScope =
      path.startsWith("beebox/") ||
      path.startsWith("tap-check/") ||
      path === "package.json" ||
      path === "pnpm-lock.yaml" ||
      path === "pnpm-workspace.yaml";
    if (!inScope) return false;
    return !path.endsWith(".md");
  });
}

/**
 * The tests the graph points at for a set of changed paths — every test that
 * imports one of them, plus any changed path that is itself a test.
 *
 * This is *only* the graph's opinion. It deliberately knows nothing about
 * policy: no `alwaysRun` and no unresolved fail-open. Those belong to the
 * selector.
 */
export function implicatedTests(input: { graph: TestGraph; changed: string[] }): Set<string> {
  const { graph } = input;
  const changed = scopedChanges(input.changed);
  const changedSet = new Set(changed);
  const implicated = new Set<string>();
  for (const [entry, deps] of graph.tests) {
    if (changedSet.has(entry)) {
      implicated.add(entry);
      continue;
    }
    for (const path of changed) {
      if (deps.has(path)) {
        implicated.add(entry);
        break;
      }
    }
  }
  return implicated;
}
