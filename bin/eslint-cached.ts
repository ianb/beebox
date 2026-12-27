/**
 * eslint with a cache that is only reused while no lintable source has changed.
 *
 *   node --import tsx ../bin/eslint-cached.ts <cache-name> <eslint args…>   # from the package
 *
 * eslint's own cache knows a file by its own content. The type-aware rules also
 * read the types a file imports, so a change in `B.ts` left `A.tsx` with its old
 * verdict, in either direction. Here the cache file's name carries a hash of
 * every source and config file eslint could read (`sourceKey`), so any such
 * change starts a fresh cache. A run with nothing changed since the last one
 * still skips the program load, which is most of eslint's time.
 *
 * Agents share a checkout, so a file can change while eslint runs. The run's
 * verdicts then belong to neither state, and its cache is deleted. An edit
 * that is undone before the run ends is not noticed.
 *
 * See issues/closed/bugs/2026-09-06-eslint-cache-stale-for-cross-file-type-rules.md.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { git, gitTopLevel } from "./lib/git.js";

const CACHE_DIR = "node_modules/.cache/eslint";

/** What can change a verdict: source, the configs (`tsconfig`, `package.json`, eslint's own), and installed packages. */
const KEYED_FILES = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "json"].map((extension) => `*.${extension}`);

/** The content of a changed file, or a marker for one that is gone. */
function changedContent(path: string): Buffer | string {
  try {
    return readFileSync(path);
  } catch (_e) {
    // Deleted, or removed since git listed it: either way its absence is the state.
    return "absent";
  }
}

/**
 * What pnpm installed, which `pnpm-lock.yaml` only predicts: a pull changes that
 * file, and `node_modules` stays old until the next `pnpm install`.
 */
const INSTALLED_LOCKFILE = "node_modules/.pnpm/lock.yaml";

/**
 * Gitignored type declarations that beebox's own source imports through its
 * package exports (`beebox/view-widgets`). A pathspec without a fixed directory
 * would make git walk `node_modules`, half a second for each key.
 */
const GENERATED_DECLARATIONS = "beebox/dist/*.d.ts";

/**
 * A hash of every keyed file in the checkout, as it is on disk. Of the
 * gitignored files, only the installed lockfile and generated declarations count.
 */
export function sourceKey(repoRoot: string): string {
  const pathspec = ["--", ...KEYED_FILES, "pnpm-lock.yaml"];
  const hash = createHash("sha256");
  // The index holds a content hash for each tracked file; only files that
  // differ from it, and untracked ones, have to be read.
  hash.update(git(["ls-files", "-s", "-z", ...pathspec], { cwd: repoRoot, onError: "throw" }));
  const changed = git(["ls-files", "-m", "-o", "--exclude-standard", "-z", ...pathspec], { cwd: repoRoot, onError: "throw" });
  const generated = git(["ls-files", "-o", "-i", "--exclude-standard", "-z", "--", GENERATED_DECLARATIONS], { cwd: repoRoot, onError: "throw" });
  const onDisk = `${changed}\0${generated}`.split("\0").filter((entry) => entry !== "");
  for (const path of new Set([INSTALLED_LOCKFILE, ...onDisk])) {
    hash.update(`\0${path}\0`).update(changedContent(join(repoRoot, path)));
  }
  return hash.digest("hex").slice(0, 16);
}

/** Delete this cache's files for every other key. A lost one costs a slower run, never a wrong verdict. */
function pruneOthers(input: { name: string; keep: string }): void {
  let entries: string[];
  try {
    entries = readdirSync(CACHE_DIR);
  } catch (_e) {
    // No cache directory yet: nothing to prune.
    return;
  }
  for (const entry of entries) {
    // `<name>` alone is the unkeyed cache this replaced.
    const ours = entry === input.name || entry.startsWith(`${input.name}-`);
    if (ours && entry !== input.keep) rmSync(join(CACHE_DIR, entry), { force: true });
  }
}

function main(argv: string[]): number {
  const [name, ...eslintArgs] = argv;
  if (name === undefined || eslintArgs.length === 0) {
    console.error("usage: eslint-cached.ts <cache-name> <eslint args…>");
    return 2;
  }
  const repoRoot = gitTopLevel(process.cwd());
  const key = sourceKey(repoRoot);
  const keep = `${name}-${key}`;
  pruneOthers({ name, keep });
  const location = join(CACHE_DIR, keep);
  const result = spawnSync(
    "pnpm",
    ["exec", "eslint", "--cache", "--cache-strategy", "content", "--cache-location", location, ...eslintArgs],
    { stdio: "inherit" },
  );
  if (sourceKey(repoRoot) !== key) rmSync(location, { force: true });
  if (result.error !== undefined) throw result.error;
  return result.status ?? 1;
}

if (process.argv[1] !== undefined && import.meta.filename === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
