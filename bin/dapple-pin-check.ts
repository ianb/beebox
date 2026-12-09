// The pinned-copy check (plan:dapple-split, Track 3). The monorepo's dapple/
// is a copy of one upstream commit of ianb/dapple, recorded in
// dapple/UPSTREAM as { url, commit, tree }. A commit whose dapple/ tree,
// minus UPSTREAM, is not that commit's tree is refused: the library is
// changed upstream and brought in with bin/dapple-update. A pin whose commit
// is "local" (bin/dapple-update <path>, for testing work in progress) is
// refused too. Without dapple/UPSTREAM the check is inactive.
//
//   node --import tsx bin/dapple-pin-check.ts            # the staged index
//   node --import tsx bin/dapple-pin-check.ts --rev HEAD # a commit (bin/land, before merging)
import { execFileSync } from "node:child_process";

export const PIN_PATH = "dapple/UPSTREAM";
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
export function checkPin(args: { pinText: string | null; copyTree: string }): PinVerdict {
  if (args.pinText === null) return { ok: true };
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

/** The verdict for the staged index (rev undefined) or a commit, in the checkout at cwd. */
export function pinVerdictAt(cwd: string, rev: string | undefined): PinVerdict {
  const pinText = readPin(cwd, rev === undefined ? `:${PIN_PATH}` : `${rev}:${PIN_PATH}`);
  if (pinText === null) return { ok: true };
  const tree = rev === undefined ? git(cwd, { args: ["write-tree", "--prefix=dapple/"] }) : git(cwd, { args: ["rev-parse", `${rev}:dapple`] });
  return checkPin({ pinText, copyTree: treeWithoutPin(cwd, tree) });
}

function main(argv: string[]): number {
  if (argv[0] === "--rev" && argv[1] === undefined) {
    console.error("usage: dapple-pin-check.ts [--rev <commit>]");
    return 2;
  }
  const verdict = pinVerdictAt(process.cwd(), argv[0] === "--rev" ? argv[1] : undefined);
  if (verdict.ok) return 0;
  console.error(`dapple-pin-check: ${verdict.message}`);
  return 1;
}

if (process.argv[1] === import.meta.filename) process.exitCode = main(process.argv.slice(2));
