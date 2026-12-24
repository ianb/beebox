// The pinned-copy check (plan:dapple-split, Track 3). The monorepo's dapple/
// is a copy of one upstream commit of ianb/dapple, recorded in
// dapple/UPSTREAM as { url, commit, tree }. A commit whose dapple/ tree,
// minus UPSTREAM, is not that commit's tree is refused: the library is
// changed upstream and brought in with bin/dapple-update. A pin whose commit
// is "local" (bin/dapple-update <path>, for testing work in progress) is
// refused too, as is a pin naming any other upstream than ianb/dapple
// (DAPPLE_UPSTREAM_URL overrides it, for testing against a scratch upstream).
// Without dapple/UPSTREAM the check is inactive, unless the base had one:
// deleting the pin is refused.
//
//   node --import tsx bin/dapple-pin-check.ts                           # the staged index, base HEAD
//   node --import tsx bin/dapple-pin-check.ts --repo <checkout> --rev <branch> --base main # bin/land, before merging
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

export const PIN_PATH = "dapple/UPSTREAM";
export const UPSTREAM_URL = process.env["DAPPLE_UPSTREAM_URL"] ?? "https://github.com/ianb/dapple.git";
const UPDATE = "change the library in ianb/dapple, push it, then run bin/dapple-update <commit>";

export interface Pin {
  url: string;
  commit: string;
  tree: string;
}

export type PinVerdict = { ok: true } | { ok: false; message: string };

function isPin(value: unknown): value is Pin {
  if (typeof value !== "object" || value === null) return false;
  const v: Record<string, unknown> = { ...value };
  return typeof v["url"] === "string" && typeof v["commit"] === "string" && typeof v["tree"] === "string";
}

/** The verdict for a pin (its file text, or null when absent) and dapple/'s tree minus the pin. */
export function checkPin(args: { pinText: string | null; copyTree: string; basePinned: boolean }): PinVerdict {
  if (args.pinText === null) {
    return args.basePinned ? { ok: false, message: `this removes ${PIN_PATH}, which turns off the pinned-copy check; a rollback of the split changes this check deliberately.` } : { ok: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(args.pinText);
  } catch (e) {
    return { ok: false, message: `${PIN_PATH} is not JSON (${e instanceof Error ? e.message : String(e)}); bin/dapple-update writes it.` };
  }
  if (!isPin(parsed)) return { ok: false, message: `${PIN_PATH} needs string url, commit and tree; bin/dapple-update writes it.` };
  if (parsed.commit === "local") {
    return { ok: false, message: `dapple/ holds a local upstream checkout (bin/dapple-update <path>), which cannot be committed; ${UPDATE}.` };
  }
  if (parsed.url !== UPSTREAM_URL) {
    return { ok: false, message: `${PIN_PATH} names ${parsed.url}, not ${UPSTREAM_URL}; ${UPDATE}.` };
  }
  if (parsed.tree !== args.copyTree) {
    return { ok: false, message: `dapple/ is a pinned copy of ${parsed.url} at ${parsed.commit.slice(0, 12)} and its files no longer match it; ${UPDATE}.` };
  }
  return { ok: true };
}

function git(cwd: string, call: { args: string[]; input?: string }): string {
  return execFileSync("git", call.args, { cwd, encoding: "utf8", input: call.input, stdio: ["pipe", "pipe", "inherit"] }).trim();
}

/** A tree's entries minus the pin file, written as a tree object. */
function treeWithoutPin(cwd: string, tree: string): string {
  const entries = git(cwd, { args: ["ls-tree", tree] }).split("\n").filter((line) => !line.endsWith("\tUPSTREAM"));
  return git(cwd, { args: ["mktree"], input: `${entries.join("\n")}\n` });
}

function readPin(cwd: string, spec: string): string | null {
  try {
    return execFileSync("git", ["show", spec], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch (_e) {
    // Absent in this tree or index: the check is inactive.
    return null;
  }
}

/** The verdict for the staged index (rev undefined) or a commit, against a base commit, in the checkout at cwd. */
export function pinVerdictAt(cwd: string, at: { rev: string | undefined; base: string }): PinVerdict {
  const pinText = readPin(cwd, at.rev === undefined ? `:${PIN_PATH}` : `${at.rev}:${PIN_PATH}`);
  const basePinned = readPin(cwd, `${at.base}:${PIN_PATH}`) !== null;
  if (pinText === null) return checkPin({ pinText, copyTree: "", basePinned });
  const tree = at.rev === undefined ? git(cwd, { args: ["write-tree", "--prefix=dapple/"] }) : git(cwd, { args: ["rev-parse", `${at.rev}:dapple`] });
  return checkPin({ pinText, copyTree: treeWithoutPin(cwd, tree), basePinned });
}

function main(argv: string[]): number {
  const { values } = parseArgs({ args: argv, strict: true, options: { repo: { type: "string" }, rev: { type: "string" }, base: { type: "string" } } });
  const verdict = pinVerdictAt(values.repo ?? process.cwd(), { rev: values.rev, base: values.base ?? "HEAD" });
  if (verdict.ok) return 0;
  console.error(`dapple-pin-check: ${verdict.message}`);
  return 1;
}

if (process.argv[1] === import.meta.filename) process.exitCode = main(process.argv.slice(2));
