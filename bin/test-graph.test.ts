// Tests for the derived test->source import graph. Runs the real esbuild pass
// over a synthetic fixture tree, so the edge cases that matter (ambiguity,
// directory-vs-file candidates, dangling imports) are exercised for real
// rather than mocked. Run with:
//   node --import tsx --test bin/test-graph.test.ts
// (or `pnpm test` at the repo root, which runs every bin/*.test.ts this way).

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { buildGraphFrom } from "./test-graph.js";
import { fixture } from "./test-graph-fixture.js";
import { scopedChanges, type TestGraph } from "./test-graph-query.js";

/** Dependencies of one entrypoint, as package-relative paths. */
function depsOf(graph: TestGraph, entry: string): string[] {
  const deps = graph.tests.get(`pkg/${entry}`);
  assert.ok(deps !== undefined, `no graph entry for ${entry}; have ${[...graph.tests.keys()].join(", ")}`);
  return [...deps].map((d) => d.replace(/^pkg\//, "")).toSorted();
}

async function withFixture(files: Record<string, string>, fn: (g: TestGraph) => void): Promise<void> {
  const fx = fixture(files);
  try {
    fn(await buildGraphFrom(fx.config));
  } finally {
    fx.cleanup();
  }
}

test("a test's transitive imports all become edges", async () => {
  await withFixture(
    {
      "test/a.test.ts": ['import { top } from "../src/top.js";', "top();"].join("\n"),
      "src/top.ts": 'import { deep } from "./deep.js";\nexport const top = () => deep();\n',
      "src/deep.ts": "export const deep = () => 1;\n",
      "src/unrelated.ts": "export const unrelated = 2;\n",
    },
    (graph) => {
      assert.deepEqual(depsOf(graph, "test/a.test.ts"), [
        "src/deep.ts",
        "src/top.ts",
        "test/a.test.ts",
      ]);
      // The file nothing imports is absent from the universe: that is what
      // makes "no test imports this" a state the selector can detect.
      assert.equal(graph.universe.has("pkg/src/unrelated.ts"), false);
    },
  );
});

test("a NodeNext .js specifier resolves to its .tsx sibling", async () => {
  await withFixture(
    {
      "test/a.test.ts": ['import { widget } from "../src/widget.js";', "widget();"].join("\n"),
      "src/widget.tsx": "export const widget = () => 1;\n",
    },
    (graph) => {
      assert.deepEqual(depsOf(graph, "test/a.test.ts"), ["src/widget.tsx", "test/a.test.ts"]);
    },
  );
});

test("a directory is never mistaken for a module — the index file wins", async () => {
  // Regression: `existsSync` alone matches the DIRECTORY `src/trpc` for the
  // specifier `../src/trpc`, and esbuild then fails with "is a directory".
  // This is the same directory-index shape as the loader's known TSX flake.
  await withFixture(
    {
      "test/a.test.ts": ['import { client } from "../src/trpc";', "client();"].join("\n"),
      "src/trpc/index.ts": "export const client = () => 1;\n",
    },
    (graph) => {
      assert.deepEqual(depsOf(graph, "test/a.test.ts"), ["src/trpc/index.ts", "test/a.test.ts"]);
      assert.equal(graph.unresolved.size, 0);
    },
  );
});

test("an ambiguous specifier yields BOTH candidates as edges", async () => {
  // Over-approximating costs extra test runs; picking one silently loses an
  // edge, which is a shipped regression. Both must appear.
  await withFixture(
    {
      "test/a.test.ts": ['import { pick } from "../src/pick.js";', "pick();"].join("\n"),
      "src/pick.ts": "export const pick = () => 1;\n",
      "src/pick.tsx": "export const pick = () => 2;\n",
    },
    (graph) => {
      assert.ok(graph.ambiguousEdges > 0, "expected the ambiguity to be counted");
      // Asserting only `universe` is what let a real bug through: extras were
      // in `universe` (so `isAccounted` said yes) but in no test's deps (so
      // `implicatedTests` selected nothing) — a change to the extra candidate
      // would have looked understood and run almost nothing. Assert BOTH, and
      // assert implication, which is what actually gets used.
      assert.deepEqual(depsOf(graph, "test/a.test.ts"), [
        "src/pick.ts",
        "src/pick.tsx",
        "test/a.test.ts",
      ]);
      assert.ok(graph.universe.has("pkg/src/pick.ts"));
      assert.ok(graph.universe.has("pkg/src/pick.tsx"));
    },
  );
});

test("a dangling import marks its entrypoint unresolved without failing the build", async () => {
  await withFixture(
    {
      "test/broken.test.ts": ['import { gone } from "../src/gone.js";', "gone();"].join("\n"),
      "test/fine.test.ts": ['import { ok } from "../src/ok.js";', "ok();"].join("\n"),
      "src/ok.ts": "export const ok = () => 1;\n",
    },
    (graph) => {
      assert.ok(
        graph.unresolved.has("pkg/test/broken.test.ts"),
        `expected broken.test.ts unresolved, got ${[...graph.unresolved].join(", ")}`,
      );
      // One broken import must not disable selection for everything else.
      assert.equal(graph.unresolved.has("pkg/test/fine.test.ts"), false);
    },
  );
});

test("the @shared alias resolves, and only the configured prefix does", async () => {
  await withFixture(
    {
      "test/a.test.ts": ['import { s } from "@shared/thing.js";', "s();"].join("\n"),
      "src/shared/thing.ts": "export const s = () => 1;\n",
    },
    (graph) => {
      assert.deepEqual(depsOf(graph, "test/a.test.ts"), ["src/shared/thing.ts", "test/a.test.ts"]);
    },
  );
});

// ── scope ───────────────────────────────────────────────────────────────────

test("paths outside beebox cannot make a change unaccounted", () => {
  // /finish routes bin/, issues/, ios-app/ etc. to their own verification.
  // Treating them as unaccounted here would send almost every branch to the
  // full suite for reasons that have nothing to do with this suite.
  assert.deepEqual(
    scopedChanges([
      "bin/test-graph.ts",
      "issues/bugs/x.md",
      "ios-app/App.swift",
      "research/notes.md",
      "beebox/src/core/box.ts",
    ]),
    ["beebox/src/core/box.ts"],
  );
});

test("prose markdown is out of scope, but a test file is not", () => {
  // Load-bearing: counting prose drops the accounted rate from 63% to 27%.
  // Safe only because no test reads the repo's own prose — doc-check does,
  // and it is a pre-commit hook outside tap.
  assert.deepEqual(
    scopedChanges([
      "beebox/docs/testing.md",
      "beebox/docs/security-overview.md",
      "beebox/src/services/AGENTS.md",
      "beebox/test/core/box.test.ts",
    ]),
    ["beebox/test/core/box.test.ts"],
  );
});

test("dependency manifests stay in scope", () => {
  assert.deepEqual(scopedChanges(["package.json", "pnpm-lock.yaml"]), ["package.json", "pnpm-lock.yaml"]);
});

test("test/manual is excluded, mirroring .taprc", async () => {
  await withFixture(
    {
      "test/a.test.ts": "export const a = 1;\n",
      "test/manual/slow.test.ts": "export const slow = 1;\n",
    },
    (graph) => {
      assert.deepEqual([...graph.tests.keys()], ["pkg/test/a.test.ts"]);
    },
  );
});

test("an import whose exports go unused is still an edge", async () => {
  await withFixture(
    {
      "test/a.test.ts": ['import { used } from "../src/mid.js";', "used();"].join("\n"),
      "src/mid.ts": [
        'import { leaf } from "./leaf.js";',
        "export const used = () => 1;",
        "export const unused = () => leaf();",
      ].join("\n"),
      "src/leaf.ts": "export const leaf = () => 2;\n",
    },
    (graph) => {
      // Tree-shaking drops leaf.ts from a bundle of a.test.ts. The graph reads
      // import records instead, so a change to leaf.ts still selects the test.
      assert.deepEqual(depsOf(graph, "test/a.test.ts"), ["src/leaf.ts", "src/mid.ts", "test/a.test.ts"]);
    },
  );
});

test("named imports through a package re-export still build", async () => {
  await withFixture(
    {
      "test/a.test.ts": ['import { parse } from "../src/syntax.js";', "parse();"].join("\n"),
      "test/b.test.ts": ['import { parse } from "../src/syntax.js";', "parse();"].join("\n"),
      "src/syntax.ts": 'export * from "some-package";\n',
    },
    (graph) => {
      // esbuild's code splitting rejects this shape, which is why the build
      // bundles one synthetic entry instead.
      assert.deepEqual(graph.unresolved, new Set());
      assert.deepEqual(depsOf(graph, "test/b.test.ts"), ["src/syntax.ts", "test/b.test.ts"]);
    },
  );
});

test("a failed build leaves every test unresolved and says why", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  await withFixture(
    {
      "test/bad.test.ts": "export const = ;\n",
      "test/fine.test.ts": "export const fine = 1;\n",
    },
    (graph) => {
      assert.equal(graph.tests.size, 0);
      assert.deepEqual([...graph.unresolved].toSorted(), ["pkg/test/bad.test.ts", "pkg/test/fine.test.ts"]);
      const printed = errors.mock.calls.map((call) => String(call.arguments[0])).join("\n");
      assert.match(printed, /every test is marked unresolved/);
      assert.match(printed, /bad\.test\.ts:1:/);
    },
  );
});

test("a computed import's matched files are edges", async () => {
  await withFixture(
    {
      "test/a.test.ts": ["const name = String(Date.now());", "await import(`../src/plugin-${name}.ts`);"].join("\n"),
      "src/plugin-one.ts": 'import { leaf } from "./leaf.js";\nexport const one = leaf;\n',
      "src/leaf.ts": "export const leaf = 1;\n",
    },
    (graph) => {
      assert.deepEqual(depsOf(graph, "test/a.test.ts"), ["src/leaf.ts", "src/plugin-one.ts", "test/a.test.ts"]);
    },
  );
});

test("a real file named like the synthetic entry keeps its own edges", async () => {
  await withFixture(
    {
      "test/a.test.ts": 'import "../test-graph-entry.ts";\n',
      "test/b.test.ts": "export const b = 1;\n",
      "test-graph-entry.ts": 'import "./src/leaf.ts";\n',
      "src/leaf.ts": "export const leaf = 1;\n",
    },
    (graph) => {
      assert.deepEqual(depsOf(graph, "test/a.test.ts"), ["src/leaf.ts", "test-graph-entry.ts", "test/a.test.ts"]);
    },
  );
});

test("a bare computed import matches files in its own directory", async () => {
  await withFixture(
    {
      "test/a.test.ts": ["const name = String(Date.now());", "await import(`../src/${name}.ts`);"].join("\n"),
      "src/one.ts": "export const one = 1;\n",
    },
    (graph) => {
      assert.ok(depsOf(graph, "test/a.test.ts").includes("src/one.ts"));
    },
  );
});

test("a computed import from outside the package root matches package files", async () => {
  const fx = fixture({
    "../bin/probe.test.ts": ["const name = String(Date.now());", "await import(`../pkg/src/schema-${name}.ts`);"].join("\n"),
    "src/schema-a.ts": "export const a = 1;\n",
  });
  try {
    const graph = await buildGraphFrom({ ...fx.config, entrypoints: [join(fx.root, "bin/probe.test.ts")] });
    assert.deepEqual([...(graph.tests.get("bin/probe.test.ts") ?? [])].toSorted(), [
      "bin/probe.test.ts",
      "pkg/src/schema-a.ts",
    ]);
  } finally {
    fx.cleanup();
  }
});
