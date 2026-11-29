#!/usr/bin/env node --import tsx
/**
 * American spelling (`pnpm american-spelling <mode>`), plan:american-spelling.
 * The word map and matcher are `bin/lib/british-spellings.ts`.
 *
 *   check       `.husky/pre-commit`: the lines the staged diff adds, outside
 *               the exempt paths. Prints `path:line: <found> → <American>` per hit
 *               and exits 1 on any. Lines a commit keeps or removes are not
 *               its concern.
 *   inventory   Every writable tracked file (see `writableFiles`). Same output;
 *               exits 1 on any hit. The sweep's final verification.
 *   apply [<path-prefix>...]
 *               Rewrites writable tracked files under the prefixes (default:
 *               all), generated artifacts excepted. Prints the files it
 *               changed and any mixed-case hit it left for a person.
 */

import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { git, gitTopLevel } from "./lib/git.js";
import { americanize, EXEMPT_PATHS, findBritish } from "./lib/british-spellings.js";

/** Produced by a build from other tracked files; regenerate them, never rewrite. */
const GENERATED = new Set([
  "dev/canvas-loop.html",
  "dev/canvas-loop-examples.html",
  "dev/devprocess-talk/chunks/preview.html",
  "beebox/docs/doc-graph.md",
  "beebox/docs/doc-graph.html",
]);

const LOCKFILES = new Set(["pnpm-lock.yaml", "package-lock.json", "yarn.lock", "skills-lock.json"]);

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
  return tracked.filter((p) => !excluded.has(p) && !EXEMPT_PATHS.has(p) && !LOCKFILES.has(p.split("/").at(-1) ?? ""));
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

/** Added lines of the staged diff, by path and new line number. */
function stagedAdditions(root: string): { path: string; line: number; text: string }[] {
  const diff = git(["diff", "--cached", "--no-color", "--no-ext-diff", "-U0", "--diff-filter=ACMR"], { cwd: root, onError: "throw" });
  const added: { path: string; line: number; text: string }[] = [];
  let path: string | null = null;
  let next = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      path = line === "+++ /dev/null" ? null : line.slice(6);
    } else if (line.startsWith("@@")) {
      next = Number(/\+(\d+)/u.exec(line)?.[1] ?? "0");
    } else if (line.startsWith("+") && path !== null) {
      added.push({ path, line: next, text: line.slice(1) });
      next += 1;
    }
  }
  return added;
}

function check(root: string): number {
  const excluded = attributeExcluded(root, [...new Set(stagedAdditions(root).map((a) => a.path))]);
  let total = 0;
  for (const { path, line, text } of stagedAdditions(root)) {
    if (EXEMPT_PATHS.has(path) || excluded.has(path) || LOCKFILES.has(path.split("/").at(-1) ?? "")) continue;
    total += report({ path, line }, text);
  }
  if (total > 0) {
    process.stderr.write(`american-spelling: ${String(total)} British spelling(s) in added lines; write the American form (bin/lib/british-spellings.ts lists them and the kept literals).\n`);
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
  if (mode === "check" && rest.length === 0) process.exit(check(root) > 0 ? 1 : 0);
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
