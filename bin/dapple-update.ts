// bin/dapple-update <commit | path>: refresh the monorepo's
// pinned copy of dapple (plan:dapple-split, Track 4).
//
// <commit>: fetch upstream into a cache clone, refuse a commit no upstream
// branch contains (it was never pushed), replace dapple/'s tracked files with
// that commit's tree, write dapple/UPSTREAM, reinstall, and commit
// "dapple: update to <short sha>" with upstream's log for the range.
//
// Upstream's standalone files stay out of the copy (UPSTREAM_ONLY): a nested
// pnpm-workspace.yaml makes pnpm treat dapple/ as a workspace of its own and
// prunes the monorepo's install. The public site's build and pieces (site/,
// gallery/) are upstream's alone. The pin's tree is upstream's tree without them.
//
// That commit runs the monorepo's pre-commit checks on the copied files
// (spelling, doc-check, the personal blocklist). Fix a refusal upstream, push,
// and rerun with the new commit; a blocklist false positive gets a `!` allow
// line instead. A refused run leaves its copy staged, so first discard it:
//   git reset -q; git checkout -- dapple; git clean -fdq dapple
// and restore pnpm-lock.yaml with `git checkout`. If the update replaced a local
// trial, read that file's diff first: it can hold an edit made before the run.
// After the commit, run the tests that read upstream's docs and API:
//   cd beebox && pnpm exec tap 'test/core/docs-gen/**/*.test.ts' 'test/cli/commands/figure/**/*.test.ts'
//
// It refuses to start with anything staged or with uncommitted changes in
// dapple/ (they would be lost or swept into its commit), except after a local
// trial, whose copied files it replaces. The upstream is ianb/dapple, or
// DAPPLE_UPSTREAM_URL for testing (bin/dapple-pin-check refuses to commit
// such a pin).
//
// <path>: copy a local upstream checkout's working files (tracked and
// untracked, not ignored) for testing work in progress, and write a pin whose
// commit is "local". bin/dapple-pin-check refuses to commit or land it; push
// upstream, then run this again with the pushed commit.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PIN_PATH, UPSTREAM_URL, type Pin } from "./dapple-pin-check.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const COPY = path.join(ROOT, "dapple");
/** Top-level upstream entries the monorepo copy leaves out. */
const UPSTREAM_ONLY = new Set([".github", "gallery", "pnpm-lock.yaml", "pnpm-workspace.yaml", "site"]);

class DirtyCopyError extends Error {
  constructor(readonly paths: string[]) {
    super(`dapple-update: commit or discard these first; the update would lose them or commit them:\n${paths.map((p) => `  ${p}`).join("\n")}`);
    this.name = "DirtyCopyError";
  }
}

class UnpushedCommitError extends Error {
  constructor(readonly detail: { commit: string; url: string }) {
    super(`dapple-update: ${detail.commit} is on no branch of ${detail.url}; push it first.`);
    this.name = "UnpushedCommitError";
  }
}

function run(command: string, call: { args: string[]; cwd: string; input?: Buffer }): string {
  return execFileSync(command, call.args, { cwd: call.cwd, input: call.input, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"], maxBuffer: 1 << 28 }).trim();
}

function git(cwd: string, args: string[]): string {
  return run("git", { args, cwd });
}

/** A bare cache clone of the upstream, fetched now. */
function cacheClone(url: string): string {
  const dir = path.join(os.homedir(), ".cache/beebox/dapple", url.replaceAll(/[^\w.-]+/g, "_"));
  if (!existsSync(dir)) {
    mkdirSync(path.dirname(dir), { recursive: true });
    git(ROOT, ["clone", "--quiet", "--bare", url, dir]);
  }
  git(dir, ["fetch", "--quiet", "--prune", "origin", "+refs/heads/*:refs/heads/*"]);
  return dir;
}

/** The commit's tree without the upstream-only entries, written in the clone. */
function copyTree(clone: string, commit: string): string {
  const entries = git(clone, ["ls-tree", commit]).split("\n").filter((line) => !UPSTREAM_ONLY.has(line.split("\t")[1] ?? ""));
  return run("git", { args: ["mktree"], cwd: clone, input: Buffer.from(`${entries.join("\n")}\n`) });
}

function nulList(output: string): string[] {
  return output.split("\0").filter((f) => f !== "");
}

/**
 * Refuse anything staged, and uncommitted changes in dapple/, unless the copy
 * is a local trial (pin commit "local"): its copied files are the update's to
 * replace.
 */
function assertClean(): void {
  const staged = nulList(git(ROOT, ["diff", "--cached", "--name-only", "-z"]));
  const trial = previousPin() === "local";
  // The root lockfile is committed with the update, so an unrelated edit to it would be too.
  const scope = trial ? [] : ["dapple", "pnpm-lock.yaml"];
  const dirty = scope.length === 0 ? [] : nulList(execFileSync("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", ...scope], { cwd: ROOT, encoding: "utf8" })).map((line) => line.slice(3));
  const blocking = [...new Set([...staged.filter((p) => !trial || !p.startsWith("dapple/")), ...dirty])];
  if (blocking.length > 0) throw new DirtyCopyError(blocking);
}

/** Delete dapple/'s tracked and untracked files, keeping ignored ones (node_modules, out/). */
function clearCopy(): void {
  const files = nulList(git(ROOT, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "dapple"]));
  for (const file of files) rmSync(path.join(ROOT, file), { force: true });
}

function writePin(pin: Pin): void {
  writeFileSync(path.join(ROOT, PIN_PATH), `${JSON.stringify(pin, null, 2)}\n`);
}

function reinstall(): void {
  run("pnpm", { args: ["install", "--lockfile-only"], cwd: ROOT });
  run("pnpm", { args: ["install"], cwd: ROOT });
}

/** The current pin's commit ("local" for a trial), or undefined without a pin. */
function previousPin(): string | undefined {
  const file = path.join(ROOT, PIN_PATH);
  if (!existsSync(file)) return undefined;
  const pin: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (typeof pin !== "object" || pin === null || !("commit" in pin) || typeof pin.commit !== "string") return undefined;
  return pin.commit;
}

function previousCommit(): string | undefined {
  const commit = previousPin();
  return commit === "local" ? undefined : commit;
}

function updateToCommit(rev: string, url: string): void {
  const clone = cacheClone(url);
  let commit: string;
  try {
    commit = execFileSync("git", ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], { cwd: clone, encoding: "utf8" }).trim();
  } catch (_e) {
    // Not in the fetched clone: never pushed (or mistyped).
    throw new UnpushedCommitError({ commit: rev, url });
  }
  if (git(clone, ["for-each-ref", "--contains", commit, "refs/heads"]) === "") {
    throw new UnpushedCommitError({ commit, url });
  }
  const before = previousCommit();
  const tree = copyTree(clone, commit);
  clearCopy();
  const archive = execFileSync("git", ["archive", "--format=tar", tree], { cwd: clone, maxBuffer: 1 << 30 });
  mkdirSync(COPY, { recursive: true });
  run("tar", { args: ["-x", "-C", COPY], cwd: ROOT, input: archive });
  writePin({ url, commit, tree });
  reinstall();
  git(ROOT, ["add", "-A", "--", "dapple", "pnpm-lock.yaml"]);
  const paths = ["--", "dapple", "pnpm-lock.yaml"];
  const log = before === undefined ? "" : git(clone, ["log", "--oneline", `${before}..${commit}`]);
  const message = `dapple: update to ${commit.slice(0, 12)}\n\n${log === "" ? `Pinned to ${url} at ${commit}.` : `Upstream ${url}, ${before?.slice(0, 12) ?? ""}..${commit.slice(0, 12)}:\n\n${log}`}\n`;
  execFileSync("git", ["commit", "--quiet", "-F", "-", ...paths], { cwd: ROOT, input: message, stdio: ["pipe", "inherit", "inherit"] });
  console.log(`dapple/ is ${url} at ${commit.slice(0, 12)}; committed.`);
}

function updateToCheckout(checkout: string): void {
  const files = git(checkout, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).split("\0").filter((f) => f !== "");
  clearCopy();
  for (const file of files) {
    const from = path.join(checkout, file);
    if (!existsSync(from) || UPSTREAM_ONLY.has(file.split("/")[0] ?? "")) continue; // deleted, or upstream-only
    const to = path.join(COPY, file);
    mkdirSync(path.dirname(to), { recursive: true });
    // Upstream tracks a symlink to a directory (for-agents/skills/dapple); copyFileSync cannot copy one.
    if (lstatSync(from).isSymbolicLink()) symlinkSync(readlinkSync(from), to);
    else copyFileSync(from, to);
  }
  // No path in the pin: it is never committed, and a path would trip the path-leak check first.
  writePin({ url: "local", commit: "local", tree: "" });
  reinstall();
  console.log(`dapple/ is a copy of ${checkout} (not committable); push upstream, then bin/dapple-update <commit>.`);
}

function main(argv: string[]): number {
  const [target] = argv;
  if (target === undefined || argv.length > 1) {
    console.error("usage: bin/dapple-update <commit | path-to-checkout>");
    return 2;
  }
  assertClean();
  const asPath = path.resolve(target);
  if (existsSync(asPath) && statSync(asPath).isDirectory()) updateToCheckout(asPath);
  else updateToCommit(target, UPSTREAM_URL);
  return 0;
}

if (process.argv[1] === import.meta.filename) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
