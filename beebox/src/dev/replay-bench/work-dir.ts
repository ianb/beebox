/**
 * The scratch directory of one bench invocation, and the only boxes the bench
 * will run in: the base box built here and the copies made from it. A marker
 * beside each box says the bench made it. No path given by a person reaches a run.
 */

import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { errnoCode } from "../../shared/error-guards.js";
import { repoRootOf } from "../../lib/git/repo.js";

const execFileAsync = promisify(execFile);
const PREFIX = "household-";
const MARKER = "made-by-replay-bench";
/** The box's folder name, which an agent sees in its working directory. */
export const BENCH_BOX_NAME = "hearth";

class NestedWorkDirError extends Error {
  readonly workDir: string;
  readonly repo: string;
  constructor(workDir: string, repo: string) {
    super(`The bench's scratch directory ${workDir} is inside the git repository ${repo}; point TMPDIR outside it`);
    this.name = "NestedWorkDirError";
    this.workDir = workDir;
    this.repo = repo;
  }
}

class NotABenchBoxError extends Error {
  readonly boxRoot: string;
  constructor(boxRoot: string) {
    super(`${boxRoot} was not made by the replay bench; it runs only in boxes it made`);
    this.name = "NotABenchBoxError";
    this.boxRoot = boxRoot;
  }
}

export async function makeWorkDir(): Promise<string> {
  // Resolved, because an engine records its directory with links followed.
  const workDir = await realpath(await mkdtemp(join(tmpdir(), PREFIX)));
  const repo = await repoRootOf(workDir);
  if (repo !== null) throw new NestedWorkDirError(workDir, repo);
  return workDir;
}

/** An empty, marked place for a box: the path the box itself will have. */
export async function claimBoxPath(workDir: string, slot: string): Promise<string> {
  const slotDir = join(workDir, slot);
  await mkdir(slotDir, { recursive: true });
  await writeFile(join(slotDir, MARKER), "");
  return join(slotDir, BENCH_BOX_NAME);
}

/** Refuse any box that is not one of ours. Every run calls this before it touches the box. */
export async function assertBenchBox(boxRoot: string): Promise<void> {
  const real = await realpath(boxRoot);
  const slotDir = dirname(real);
  const ours = basename(real) === BENCH_BOX_NAME && basename(dirname(slotDir)).startsWith(PREFIX);
  const marked = await readFile(join(slotDir, MARKER)).then(() => true, (error: unknown) => {
    if (errnoCode(error) === "ENOENT") return false;
    throw error;
  });
  if (!ours || !marked) throw new NotABenchBoxError(boxRoot);
}

export async function copyBox(from: string, to: string): Promise<void> {
  await assertBenchBox(from);
  // `-c` clones files on APFS, so a copy costs no space and little time.
  if (process.platform === "darwin") await execFileAsync("cp", ["-Rc", from, to]);
  else await cp(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
}

export async function removeWorkDir(path: string): Promise<void> {
  // git-annex makes its objects read-only.
  await execFileAsync("chmod", ["-R", "u+w", path]);
  await rm(path, { recursive: true, force: true });
}
