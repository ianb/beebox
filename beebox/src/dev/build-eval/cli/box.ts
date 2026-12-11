/**
 * The box copies a build eval works in. A copy leaves the given box alone;
 * before the build, the copy loses every existing source (so the builder has
 * none to copy from) and gains the one-step build procedure.
 */

import { cp, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { errnoCode } from "../../../shared/error-guards.js";
import { assertStandaloneBox } from "../../lib/box-guard.js";
import { git, gitOk, runChild } from "./bbx.js";
import { frontmatter, SCHEDULE_SUFFIX, type ScheduleCardText } from "./schedules.js";
import type { ObservedFile } from "./expectations.js";

export const PROCEDURE_PATH = "_config/procedures/build-eval.procedure.card";
const SOURCES_DIR = "_config/sources";
const SCHEDULES_DIR = "_config/schedules";
const SOURCE_SUFFIX = ".source.card";

/** A directory's entries; a directory that does not exist has none. */
async function entriesOf(dir: string): Promise<string[]> {
  try {
    return await readdir(dir, { recursive: false });
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
}

/** A fresh temporary directory for one run's box copies. */
export function makeRunDir(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "bbx-build-eval-"));
}

/** Delete a run directory. git-annex makes its object files and their directories read-only, so write permission comes back first. */
export async function removeRunDir(runDir: string): Promise<void> {
  const chmod = await runChild(["chmod", "-R", "u+w", runDir], { cwd: path.dirname(runDir) });
  if (chmod.code !== 0) console.warn(`build-eval: chmod -R u+w ${runDir} failed: ${chmod.output.trim()}`);
  await rm(runDir, { recursive: true, force: true });
}

/** Copy a standalone box (refusing one nested in another repo) to `to`. */
export async function copyBox(from: string, to: string): Promise<void> {
  await assertStandaloneBox(from);
  await cp(from, to, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true });
}

async function commitIfStaged(box: string, message: string): Promise<void> {
  const staged = await git(["diff", "--cached", "--quiet"], { cwd: box });
  if (staged.code === 0) return;
  await gitOk(["commit", "-q", "-m", message], { cwd: box });
}

/** Remove every source card, its `.attach` store, and the `source-*` schedule cards; commit. */
export async function stripSources(box: string): Promise<string[]> {
  const removed: string[] = [];
  const sourcesDir = path.join(box, SOURCES_DIR);
  for (const entry of await entriesOf(sourcesDir)) {
    if (!entry.endsWith(SOURCE_SUFFIX)) continue;
    const name = entry.slice(0, -SOURCE_SUFFIX.length);
    await rm(path.join(sourcesDir, entry), { force: true });
    await rm(path.join(sourcesDir, `${name}.attach`), { recursive: true, force: true });
    removed.push(name);
  }
  const schedulesDir = path.join(box, SCHEDULES_DIR);
  for (const entry of await readdir(schedulesDir)) {
    if (entry.startsWith("source-") && entry.endsWith(SCHEDULE_SUFFIX)) await rm(path.join(schedulesDir, entry), { force: true });
  }
  await gitOk(["add", "-A", "--", SOURCES_DIR, SCHEDULES_DIR], { cwd: box });
  await commitIfStaged(box, "Build eval: remove the existing sources");
  return removed;
}

/** The one-step procedure that hands the builder the person's request. */
export function procedureCard(request: string): string {
  const quoted = `"${request}"`.split("\n").map((line) => `            ${line}`).join("\n");
  return `---
name: build-eval
description: |-
  One agent step that receives a person's request and carries it out.
steps:
  - id: build
    description: Carry out the person's request
    run:
      agents:
        - prompt: |-
            A person who owns this box wrote to you:

${quoted}

            They have already agreed to whatever you propose, and they are
            not available to answer questions. Set this up in this box so
            that it works without you from now on. Commit what you create.
            When you are done, say what you built and what the person will
            see and when.
          max-turns: 100
---
`;
}

/** Write and commit the procedure card; return the commit, which marks "before the build". */
export async function addProcedure(box: string, request: string): Promise<string> {
  await writeFile(path.join(box, PROCEDURE_PATH), procedureCard(request));
  await gitOk(["add", "--", PROCEDURE_PATH], { cwd: box });
  await gitOk(["commit", "-q", "-m", "Build eval: the build procedure"], { cwd: box });
  return (await gitOk(["rev-parse", "HEAD"], { cwd: box })).trim();
}

class NotABuiltBoxError extends Error {
  readonly box: string;
  constructor(box: string) {
    super(`${box} has no commit that added ${PROCEDURE_PATH}; it was not built by a build eval`);
    this.name = "NotABuiltBoxError";
    this.box = box;
  }
}

/** The commit that added the build procedure: the box as it was before the build. */
export async function preBuildCommit(box: string): Promise<string> {
  const commit = (await gitOk(["log", "--diff-filter=A", "--format=%H", "-1", "--", PROCEDURE_PATH], { cwd: box })).trim();
  if (commit === "") throw new NotABuiltBoxError(box);
  return commit;
}

/** The port of the fixture URL in the build procedure's request, so a later check serves the site where the build read it. */
export async function requestPort(box: string): Promise<number | null> {
  const text = await readFile(path.join(box, PROCEDURE_PATH), "utf-8");
  const match = /http:\/\/127\.0\.0\.1:(\d+)/.exec(text);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/** The names in `dir` at `commit`; a directory the commit lacks has none. */
async function namesAt(box: string, { commit, dir }: { commit: string; dir: string }): Promise<string[]> {
  const listing = await gitOk(["ls-tree", "--name-only", commit, "--", `${dir}/`], { cwd: box });
  return listing.split("\n").filter((line) => line !== "").map((line) => path.basename(line));
}

/** The schedule cards before the build (names), and every schedule card now (with text). */
export async function scheduleCards(box: string, commit: string): Promise<{ before: Set<string>; after: ScheduleCardText[] }> {
  const strip = (file: string): string => file.slice(0, -SCHEDULE_SUFFIX.length);
  const before = new Set((await namesAt(box, { commit, dir: SCHEDULES_DIR })).filter((f) => f.endsWith(SCHEDULE_SUFFIX)).map(strip));
  const after: ScheduleCardText[] = [];
  for (const file of (await readdir(path.join(box, SCHEDULES_DIR))).filter((f) => f.endsWith(SCHEDULE_SUFFIX))) {
    after.push({ name: strip(file), text: await readFile(path.join(box, SCHEDULES_DIR, file), "utf-8") });
  }
  return { before, after };
}

/** The source names the build added, in name order. */
export async function addedSources(box: string, commit: string): Promise<string[]> {
  const strip = (file: string): string => file.slice(0, -SOURCE_SUFFIX.length);
  const before = new Set((await namesAt(box, { commit, dir: SOURCES_DIR })).filter((f) => f.endsWith(SOURCE_SUFFIX)).map(strip));
  const now = (await entriesOf(path.join(box, SOURCES_DIR))).filter((f) => f.endsWith(SOURCE_SUFFIX)).map(strip);
  return now.filter((name) => !before.has(name)).toSorted();
}

/** Each source's `operating` state (`building`, `active`, `stopped`, ...), or "unset". */
export async function sourceStates(box: string, sources: string[]): Promise<Record<string, string>> {
  const states: Record<string, string> = {};
  for (const name of sources) {
    const operating = frontmatter(await readFile(path.join(box, SOURCES_DIR, `${name}${SOURCE_SUFFIX}`), "utf-8"))["operating"];
    states[name] = typeof operating === "string" ? operating : "unset";
  }
  return states;
}

/** Every file under `dir` (relative to the box), with its text; a missing dir has none. */
export async function filesUnder(box: string, dir: string): Promise<ObservedFile[]> {
  const root = path.join(box, dir);
  const files: ObservedFile[] = [];
  if ((await entriesOf(root)).length === 0) return files;
  for (const entry of await readdir(root, { recursive: true })) {
    const full = path.join(root, entry);
    if (!(await stat(full)).isFile()) continue;
    files.push({ path: entry, text: await readFile(full, "utf-8") });
  }
  return files;
}
