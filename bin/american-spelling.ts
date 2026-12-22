#!/usr/bin/env node --import tsx
/**
 * American spelling (`pnpm american-spelling <mode>`), plan:american-spelling.
 * The word map and matcher are `bin/lib/british-spellings.ts`.
 *
 *   check       `.husky/pre-commit`: the lines the staged diff adds, outside
 *               the exempt paths. Prints `path:line: <found> → <American>` per hit
 *               and exits 1 at PATTERN_HITS or more: the check is there to
 *               stop British spelling as a habit, not a stray word or a name.
 *               Lines a commit keeps or removes are not its concern.
 *   inventory   Every writable tracked file (see `writableFiles`). Same output;
 *               exits 1 on any hit. The sweep's final verification.
 *   apply [<path-prefix>...]
 *               Rewrites writable tracked files under the prefixes (default:
 *               all), generated artifacts excepted. Prints the files it
 *               changed and any mixed-case hit it left for a person.
 */

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { git, gitTopLevel } from "./lib/git.js";
import { type AddedLine, newAgainstEveryParent, parseAddedLines } from "./lib/added-lines.js";
import { americanize, findBritish, isExemptPath } from "./lib/british-spellings.js";

/** Produced by a build from other tracked files; regenerate them, never rewrite. */
const GENERATED = new Set([
  "dev/dapple.html",
  "dev/dapple-examples.html",
  "dev/devprocess-talk/chunks/preview.html",
  "beebox/docs/doc-graph.md",
  "beebox/docs/doc-graph.html",
]);

const LOCKFILES = new Set(["pnpm-lock.yaml", "package-lock.json", "yarn.lock", "skills-lock.json"]);

/** This many hits in one commit is a habit, and blocks it; fewer are printed and pass. */
const PATTERN_HITS = 3;

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** The file's text, or null when it is not a regular UTF-8 text file the sweep may read. */
function readText(path: string): string | null {
  let bytes: Buffer;
  try {
    if (!lstatSync(path).isFile()) return null; // symlinks and anything else
    bytes = readFileSync(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
  if (bytes.includes(0)) return null;
  let text: string;
  try {
    text = utf8.decode(bytes);
  } catch (e) {
    if (e instanceof TypeError) return null; // not valid UTF-8
    throw e;
  }
  return text.startsWith("version https://git-lfs.github.com/spec/") ? null : text;
}

/** Tracked paths with `filter=lfs` or `-text` in `.gitattributes`. */
function attributeExcluded(root: string, paths: string[]): Set<string> {
  if (paths.length === 0) return new Set();
  const out = execFileSync("git", ["check-attr", "-z", "filter", "text", "--stdin"], { cwd: root, encoding: "utf-8", input: `${paths.join("\0")}\0`, maxBuffer: 64 * 1024 * 1024 });
  const fields = out.split("\0");
  const excluded = new Set<string>();
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const [path, attr, value] = [fields[i] ?? "", fields[i + 1], fields[i + 2]];
    if ((attr === "filter" && value === "lfs") || (attr === "text" && value === "unset")) excluded.add(path);
  }
  return excluded;
}

/** Tracked regular UTF-8 files, minus lockfiles, LFS and binary attributes, and exempt paths. */
function writableFiles(root: string): string[] {
  const tracked = git(["ls-files", "-z"], { cwd: root, onError: "throw" }).split("\0").filter((p) => p !== "");
  const excluded = attributeExcluded(root, tracked);
  return tracked.filter((p) => !excluded.has(p) && !isExemptPath(p) && !LOCKFILES.has(p.split("/").at(-1) ?? ""));
}

function report(at: { path: string; line: number }, text: string): number {
  const hits = findBritish(text);
  for (const hit of hits) {
    process.stdout.write(`${at.path}:${String(at.line)}: ${hit.found} → ${hit.replacement ?? "(mixed case: fix by hand)"}\n`);
  }
  return hits.length;
}

function inventory(root: string): number {
  let total = 0;
  for (const path of writableFiles(root)) {
    const text = readText(join(root, path));
    if (text === null) continue;
    for (const [index, line] of text.split("\n").entries()) total += report({ path, line: index + 1 }, line);
  }
  return total;
}

/** The lines the index adds against `base`, with header and rename settings fixed. */
function addedSince(root: string, base: string): AddedLine[] {
  const patch = git(
    ["-c", "core.quotePath=false", "diff", "--cached", base, "--no-color", "--no-ext-diff", "-M", "-U0",
      "--src-prefix=a/", "--dst-prefix=b/", "--diff-filter=ACMRT"],
    { cwd: root, onError: "throw" },
  );
  return parseAddedLines(patch);
}

/**
 * The commit's own added lines. In a merge (MERGE_HEAD present after a
 * conflict), only lines new against every parent: a line either side already
 * had is inherited, not the resolution's. A clean `git merge` runs no
 * pre-commit hook, so it checks nothing, as the other staged-content guards.
 */
function stagedAdditions(root: string): AddedLine[] {
  const head = addedSince(root, "HEAD");
  const mergeHead = resolve(root, git(["rev-parse", "--git-path", "MERGE_HEAD"], { cwd: root, onError: "throw" }));
  const parents = readText(mergeHead)?.split("\n").filter((l) => l !== "") ?? [];
  return parents.length === 0 ? head : newAgainstEveryParent(head, parents.map((p) => addedSince(root, p)));
}

function check(root: string): number {
  const additions = stagedAdditions(root);
  const excluded = attributeExcluded(root, [...new Set(additions.map((a) => a.path))]);
  let total = 0;
  for (const { path, line, text } of additions) {
    if (isExemptPath(path) || excluded.has(path) || LOCKFILES.has(path.split("/").at(-1) ?? "")) continue;
    total += report({ path, line }, text);
  }
  if (total > 0) {
    const verdict = total >= PATTERN_HITS ? "write the American form" : "a note, not a block; prefer the American form unless it is a name or a quotation";
    process.stderr.write(`american-spelling: ${String(total)} British spelling(s) in added lines; ${verdict} (bin/lib/british-spellings.ts lists them and the kept literals).\n`);
  }
  return total;
}

function apply(root: string, prefixes: string[]): void {
  let files = 0;
  let edits = 0;
  for (const path of writableFiles(root)) {
    if (GENERATED.has(path)) continue;
    if (prefixes.length > 0 && !prefixes.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`))) continue;
    const full = join(root, path);
    const text = readText(full);
    if (text === null) continue;
    let changed = 0;
    const lines = text.split("\n").map((line, index) => {
      const result = americanize(line);
      changed += result.changed;
      for (const hit of result.mixedCase) process.stdout.write(`${path}:${String(index + 1)}: ${hit.found} (mixed case: fix by hand)\n`);
      return result.text;
    });
    if (changed === 0) continue;
    writeFileSync(full, lines.join("\n"));
    files += 1;
    edits += changed;
    process.stdout.write(`${path}: ${String(changed)}\n`);
  }
  process.stdout.write(`${String(edits)} edit(s) in ${String(files)} file(s)\n`);
}

function main(): void {
  const [mode, ...rest] = process.argv.slice(2);
  const root = gitTopLevel();
  if (mode === "check" && rest.length === 0) process.exit(check(root) >= PATTERN_HITS ? 1 : 0);
  if (mode === "inventory" && rest.length === 0) {
    const total = inventory(root);
    process.stdout.write(`${String(total)} British spelling(s)\n`);
    process.exit(total > 0 ? 1 : 0);
  }
  if (mode === "apply") {
    apply(root, rest.map((p) => relative(root, join(process.cwd(), p))));
    return;
  }
  process.stderr.write("usage: american-spelling check | inventory | apply [<path-prefix>...]\n");
  process.exit(2);
}

if (process.argv[1] !== undefined && relative(process.cwd(), process.argv[1]).endsWith("bin/american-spelling.ts")) main();
