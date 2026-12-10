/**
 * The dev temp root: one private, swept directory for every development
 * process's temp files (plan:dev-tmpdir).
 *
 * Agent scripts, tests, tsx, and dev boxes call `os.tmpdir()`/`mkdtemp`/
 * `mktemp`, which on macOS land in `/var/folders/<id>/T`: Spotlight indexes it
 * and nothing removes what a script leaves (555 frame folders, 19 GB, on
 * 2026-11-21). Each development entry point replaces an OS-default TMPDIR with
 * this root; `schedules/disk-hygiene` deletes entries idle for 7 days.
 *
 * `bin/lib/dev-tmp.sh` states the same rule for shell entry points (no Node
 * start in `bin/bbx` or a launcher); `bin/test/lib/dev-tmp.test.ts` runs one
 * case table against both.
 */
import { chmodSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Longest root that keeps the deepest known nesting under the macOS socket
 * limit (103 bytes): publication's build puts tsx's pipe at
 * `<root>/bbx-publish-prepare-XXXXXX/tmp/tsx-<uid>/<pid>.pipe`, 52 bytes below
 * the root with a 3-digit uid and 7-digit pid.
 */
const DEV_TEMP_ROOT_MAX_BYTES = 51;

export class DevTempRootError extends Error {
  constructor(root: string, problem: string) {
    super(`dev temp root ${root}: ${problem}`);
    this.name = "DevTempRootError";
  }
}

/**
 * Fixed, not configurable: a root pointed elsewhere would aim the daily sweep
 * at files Bee Box never created. From the account's home (the password
 * database), not `$HOME`: tests swap `HOME` for a throwaway directory
 * (`beebox/test/helpers/isolate-user-home.ts`) whose long path would push the
 * root past its length cap, and one user's processes should share one root.
 */
export function devTempRoot(home?: string): string {
  return path.join(home ?? os.userInfo().homedir, ".cache", "beebox", "tmp");
}

/** macOS's per-user temp dir exactly (`getconf DARWIN_USER_TEMP_DIR`); a subdirectory of it is a caller's choice. */
const MACOS_USER_TEMP = /^(?:\/private)?\/var\/folders\/[^/]+\/[^/]+\/T\/?$/u;

/** Pure: the temp dir Node's `os.tmpdir()` would use (TMPDIR, else TMP, else TEMP); undefined for none. */
function effectiveTemp(env: Readonly<Record<string, string | undefined>>): string | undefined {
  for (const key of ["TMPDIR", "TMP", "TEMP"]) {
    const value = env[key];
    if (value !== undefined && value !== "") return value;
  }
  return undefined;
}

/** Pure: no temp dir set, or macOS's per-user default. Any other value is a caller's deliberate choice. */
function isOsDefaultTemp(tmpdir: string | undefined): boolean {
  if (tmpdir === undefined || tmpdir === "") return true;
  return MACOS_USER_TEMP.test(tmpdir);
}

/**
 * Pure: the variables that move a process with an OS-default TMPDIR to the dev
 * temp root; `{}` when its TMPDIR was chosen deliberately (publication's private
 * build dir, an already-moved process). `BBX_OS_TMPDIR` records the replaced
 * value: the state-migration lock keys on it, so an updated checkout and an
 * older one still under `/var/folders` share one lock.
 */
export function devTempEnv(env: Readonly<Record<string, string | undefined>>, root?: string): Record<string, string> {
  const current = effectiveTemp(env);
  const dir = root ?? devTempRoot();
  if (!isOsDefaultTemp(current)) return {};
  return {
    BBX_OS_TMPDIR: current ?? "/tmp",
    TMPDIR: dir,
    TMP: dir,
    TEMP: dir,
  };
}

/** Create the root if needed, and refuse one that is not a private directory of this user's. */
export function ensureDevTempRoot(dir?: string): string {
  const root = dir ?? devTempRoot();
  if (Buffer.byteLength(root) > DEV_TEMP_ROOT_MAX_BYTES) {
    throw new DevTempRootError(root, `longer than ${String(DEV_TEMP_ROOT_MAX_BYTES)} bytes, so sockets under it would pass the 103-byte limit`);
  }
  // Parents keep the default mode; only the root itself is private.
  mkdirSync(path.dirname(root), { recursive: true });
  try {
    mkdirSync(root, { mode: 0o700 });
  } catch (e) {
    if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
    // Already there: checked below like any existing root.
  }
  assertPrivateRoot(root);
  return root;
}

/** Refuse a root that is not a private directory of this user's: the sweep deletes under it. */
function assertPrivateRoot(root: string): void {
  const stat = lstatSync(root);
  if (stat.isSymbolicLink()) throw new DevTempRootError(root, "is a symlink");
  if (!stat.isDirectory()) throw new DevTempRootError(root, "is not a directory");
  // A symlinked parent (`~/.cache/beebox` → elsewhere) would aim the sweep elsewhere too.
  const physical = realpathSync(root);
  if (physical !== root) throw new DevTempRootError(root, `resolves to ${physical} through a symlink`);
  if (process.getuid !== undefined && stat.uid !== process.getuid()) throw new DevTempRootError(root, "is owned by another user");
  if ((stat.mode & 0o777) !== 0o700) throw new DevTempRootError(root, `has mode ${(stat.mode & 0o777).toString(8)}, not 700`);
}

/** Entries idle longer than this are swept: the age macOS uses for its own temp dir is 3 days; a week is gentler. */
const DEV_TEMP_MAX_IDLE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Chat session-ID handoff files (`beebox/src/core/chat/session/id-file.ts`):
 * written once, read for the life of a chat subprocess, which can outlast the
 * idle limit; their owner removes them when the subprocess exits.
 */
const NEVER_SWEPT = /^bbx-chat-session-[0-9a-f]+\.id$/u;

/** What the walk needs from one `lstat`. */
export interface EntryStat {
  mtimeMs: number;
  isDirectory: boolean;
}

/** The filesystem calls the walk makes; `null` when the path vanished mid-walk. */
export interface SweepFs {
  lstat: (p: string) => EntryStat | null;
  readdir: (p: string) => string[] | null;
}

/**
 * Pure over `fs`: the newest mtime of an entry and, for a directory, of every
 * descendant. `lstat` throughout, so a symlink is a leaf and its target never
 * counts (a view build links into `node_modules`, which changes on every
 * install). The directory's own mtime counts, so a folder made today of old
 * files is fresh. A path that vanishes mid-walk counts as now: something is
 * changing it, so it is not idle.
 */
function newestMtime(p: string, { fs, now }: { fs: SweepFs; now: number }): number {
  const stat = fs.lstat(p);
  if (stat === null) return now;
  let newest = stat.mtimeMs;
  if (!stat.isDirectory) return newest;
  const children = fs.readdir(p);
  if (children === null) return now;
  for (const child of children) {
    newest = Math.max(newest, newestMtime(path.join(p, child), { fs, now }));
    if (newest >= now) break;
  }
  return newest;
}

/** Pure over `fs`: whether one top-level entry of `root` is idle longer than `maxIdleMs`. */
function isIdleEntry({ root, name, fs, now, maxIdleMs }: { root: string; name: string; fs: SweepFs; now: number; maxIdleMs: number }): boolean {
  return !NEVER_SWEPT.test(name) && now - newestMtime(path.join(root, name), { fs, now }) > maxIdleMs;
}

/**
 * A path that vanished, or that this user cannot read, reads as `null` — the
 * walk counts it as fresh and keeps it, so one unreadable entry neither
 * aborts the sweep nor gets deleted.
 */
function unreadableAsNull<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch (e) {
    if (e instanceof Error && "code" in e && (e.code === "ENOENT" || e.code === "EACCES" || e.code === "EPERM")) return null;
    throw e;
  }
}

const realFs: SweepFs = {
  lstat: (p) => unreadableAsNull(() => {
    const stat = lstatSync(p);
    return { mtimeMs: stat.mtimeMs, isDirectory: stat.isDirectory() };
  }),
  readdir: (p) => unreadableAsNull(() => readdirSync(p)),
};

/**
 * Remove the dev temp root's idle entries (daily, from `schedules/disk-hygiene`).
 * Deleted, not trashed: they are temp files, as macOS treats its own temp dir.
 * Never creates the root, and refuses one that is not this user's private
 * directory. Returns the removed names.
 */
export function sweepDevTempRoot({ now, dryRun, root }: { now: number; dryRun: boolean; root?: string }): string[] {
  const dir = root ?? devTempRoot();
  // At the root only a missing directory means "nothing to sweep"; a
  // permission error there is reported, not read as an empty sweep.
  try {
    lstatSync(dir);
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") return [];
    throw e;
  }
  assertPrivateRoot(dir);
  const names = readdirSync(dir);
  const removed: string[] = [];
  // One entry at a time, deleted right after its own walk: an entry recreated
  // while a later one is being walked is never deleted on its old age.
  for (const name of names.toSorted()) {
    if (!isIdleEntry({ root: dir, name, fs: realFs, now, maxIdleMs: DEV_TEMP_MAX_IDLE_MS })) continue;
    if (!dryRun) removeTree(path.join(dir, name));
    removed.push(name);
  }
  return removed;
}

/**
 * Delete a temp entry, including trees with read-only directories. git-annex
 * makes its object directories read-only, and a recursive delete cannot
 * unlink inside them (ENOTEMPTY/EACCES), so a leftover annex temp repo failed
 * every sweep. On failure, give the owner write permission on every directory
 * (symlinks are not followed) and try once more.
 */
function removeTree(target: string): void {
  try {
    rmSync(target, { recursive: true, force: true });
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    makeDirsWritable(target);
    rmSync(target, { recursive: true, force: true });
  }
}

function makeDirsWritable(target: string): void {
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (stat === undefined || !stat.isDirectory()) return;
  chmodSync(target, (stat.mode & 0o7777) | 0o700);
  for (const name of readdirSync(target)) makeDirsWritable(path.join(target, name));
}
