// # The browsable-path index (src/server/main/file-index.ts) and quick-open matching (src/frontend/lib/path-search.ts)
//
// Quick-open is the affordance that has to survive the consolidation
// (`plan:general-browser`, Track 3). Replacing several reading surfaces
// with one is only an improvement if finding things gets *easier*; a browser
// without it would trade five surfaces for one worse one.
//
// The listing rule is ported from the doc browser rather than reinvented,
// including its deliberate exception: `.gitignore` keeps build output out, and
// then ignored markdown under `scratch/` is re-admitted, because that is where
// agents leave notes worth reading.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execa } from "execa";
import { listBrowsablePaths } from "../../../../workstreams-app/src/server/main/file-index.js";
import { scorePath, searchPaths } from "../../../../workstreams-app/src/frontend/lib/path-search.js";
import { documentLifecycle } from "../../../src/dev/doc-graph-data/document-lifecycle.js";

async function git(cwd: string, args: string[]) {
  return execa("git", args, { cwd });
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), "file-index-"));
await git(root, ["init", "-q", "-b", "main"]);
await git(root, ["config", "user.email", "t@example.com"]);
await git(root, ["config", "user.name", "Test"]);

await fs.mkdir(path.join(root, "bin/lib"), { recursive: true });
await fs.mkdir(path.join(root, "node_modules/junk"), { recursive: true });
await fs.mkdir(path.join(root, "scratch"), { recursive: true });
await fs.mkdir(path.join(root, "dist"), { recursive: true });
await fs.mkdir(path.join(root, "beebox/docs/plans"), { recursive: true });

await fs.writeFile(path.join(root, ".gitignore"), "node_modules/\ndist/\nscratch/\n");
await fs.writeFile(path.join(root, "bin/lib/exhibits-store.ts"), "export const a = 1;\n");
await fs.writeFile(path.join(root, "README.md"), "# readme\n");
await fs.writeFile(path.join(root, "node_modules/junk/index.js"), "module.exports = 1;\n");
await fs.writeFile(path.join(root, "dist/bundle.js"), "console.log(1);\n");
await fs.writeFile(path.join(root, "scratch/orientation.md"), "# notes\n");
await fs.writeFile(path.join(root, "scratch/debug.log"), "noise\n");
await fs.writeFile(path.join(root, "untracked-but-visible.ts"), "export const b = 2;\n");
await fs.writeFile(path.join(root, "beebox/docs/plans/navigation.md"), "---\nstatus: partial\n---\n# Navigation\n");

await git(root, ["add", "bin", "beebox/docs/plans/navigation.md", "README.md", ".gitignore"]);
await git(root, ["commit", "-qm", "base"]);

// ## Ignored trees stay out; `scratch/` markdown comes back in
//
// The exception is scoped twice over — to `scratch/` and to markdown — so a build
// artifact cannot ride in with the notes.
void test("The exception is scoped twice over — to scratch/ and to markdown — so a build...", async (t) => {
  const listed = (await listBrowsablePaths(root)).map((entry) => entry.relPath);
  const shape = {
    tracked: listed.includes("bin/lib/exhibits-store.ts"),
    untrackedButNotIgnored: listed.includes("untracked-but-visible.ts"),
    nodeModules: listed.some((p) => p.startsWith("node_modules/")),
    dist: listed.some((p) => p.startsWith("dist/")),
    scratchMarkdown: listed.includes("scratch/orientation.md"),
    scratchNoise: listed.includes("scratch/debug.log"),
  };
  t.check(shape, {
    tracked: true,
    untrackedButNotIgnored: true,
    nodeModules: false,
    dist: false,
    scratchMarkdown: true,
    scratchNoise: false,
  });

  // Each entry carries its kind, so the palette can show what a path is without a
  // second read.

  const kinds = (await listBrowsablePaths(root))
    .filter((entry) => entry.relPath === "README.md" || entry.relPath === "bin/lib/exhibits-store.ts")
    .map((entry) => `${entry.relPath}:${entry.kind}`)
    .toSorted();
  t.check(kinds, [
    "README.md:markdown",
    "bin/lib/exhibits-store.ts:code",
  ]);

  // Plan role and status travel with the index entry; they do not participate in
  // matching or ranking.

  const navigation = (await listBrowsablePaths(root)).find((entry) => entry.relPath.endsWith("navigation.md"));
  t.check(navigation?.lifecycle, {
    role: "proposal",
    label: "proposal",
    status: "partial",
  });

  // Plan-directory convention files stay current references, while the deliberate
  // flat history document keeps its historical role.

  t.check(
    [
      documentLifecycle("beebox/docs/plans/README.md", null),
      documentLifecycle("beebox/docs/name-history.md", null),
      documentLifecycle("docs/eslint-rule-suppression-audit.md", null),
    ],
    [
    {
      role: "reference",
      label: "current reference",
      status: null,
    },
    {
      role: "shipped-history",
      label: "history",
      status: null,
    },
    null,
  ],
  );
});

// ## Matching prefers the basename, then contiguity
//
// Typing part of a filename should find that file, not every directory that
// happens to contain the letters.
void test("Typing part of a filename should find that file, not every directory that hap...", async (t) => {
  t.teardown(async () => {
    try {
      await fs.rm(root, { recursive: true, force: true });
    } catch (error) {
      t.error(error);
    }
  });
  const corpus = [
    { relPath: "bin/lib/exhibits-store.ts", kind: "code" as const, lifecycle: null },
    { relPath: "docs/exhibits/overview.md", kind: "markdown" as const, lifecycle: null },
    { relPath: "src/store.ts", kind: "code" as const, lifecycle: null },
  ];
  const hits = searchPaths(corpus, { text: "exhibits-store", limit: 5 }).map((e) => e.relPath);
  t.check(hits, [
    "bin/lib/exhibits-store.ts",
  ]);

  // A subsequence still matches when nothing contiguous does — the reason `estore`
  // finds the file — but scores below a real substring hit.

  const scattered = scorePath("bin/lib/exhibits-store.ts", "estore");
  const contiguous = scorePath("bin/lib/exhibits-store.ts", "store");
  const missing = scorePath("bin/lib/exhibits-store.ts", "zzz");
  t.check({ scatteredMatches: scattered !== null, contiguousWins: (contiguous ?? 0) > (scattered ?? 0), missing }, {
    scatteredMatches: true,
    contiguousWins: true,
    missing: null,
  });

  // An empty query returns the corpus rather than nothing, so the palette opens with
  // something in it.

  await t.checkText(JSON.stringify(searchPaths(corpus, { text: "", limit: 2 }).length), "2");

  // Ties break toward the shorter path, which is almost always the one meant.

  const ties = searchPaths(
    [
      { relPath: "a/very/deep/nested/store.ts", kind: "code" as const, lifecycle: null },
      { relPath: "store.ts", kind: "code" as const, lifecycle: null },
    ],
    { text: "store.ts", limit: 2 },
  ).map((e) => e.relPath);
  t.check(ties, [
    "store.ts",
    "a/very/deep/nested/store.ts",
  ]);
});
