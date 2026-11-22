/**
 * One-shot migration of state directories whose names are part of Bee Box's
 * persisted identity.  A rename is deliberately a filesystem rename: it is
 * atomic on the same filesystem, preserves every file and mode, and is
 * idempotent once the new path exists.
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { withFileLock } from "./file-lock.js";
import { pathExistsStrict } from "./file-exists.js";

/** Compatibility names live here so the rest of the runtime has no scattered
 * retired-vocabulary literals. These values are read-only migration inputs. */
export const LEGACY_PACKAGE_NAME = "callback-box";
export const LEGACY_BOX_MARKER = ".cb-box";
export const LEGACY_BOX_STATE_DIR = ".callback-box";
export const LEGACY_STATE_DIR = path.join(os.homedir(), ".local/share/cb");
export const LEGACY_CONFIG_DIR = path.join(os.homedir(), ".config/cb");

export class PersistedStateConflictError extends Error {
  readonly oldPath: string;
  readonly newPath: string;

  constructor(oldPath: string, newPath: string) {
    super(`Cannot migrate persisted state: both ${oldPath} and ${newPath} exist; refusing to merge them.`);
    this.name = "PersistedStateConflictError";
    this.oldPath = oldPath;
    this.newPath = newPath;
  }
}

/**
 * An empty `newPath` directory is not a second generation of state, just a
 * directory something created ahead of the migration (a hub child booting, a
 * `mkdir -p` on the canonical path). Treating it as a conflict left boxes and
 * the machine state directory refusing every command until someone deleted it
 * by hand (2026-09-03, two local boxes and one launch). Remove it and let the
 * rename proceed; anything non-empty is still the conflict it always was.
 */
async function removeIfEmptyDir(dirPath: string): Promise<boolean> {
  let entries: string[];
  try {
    entries = await fs.readdir(dirPath);
  } catch (error) {
    if (error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR")) return false;
    throw error;
  }
  if (entries.length > 0) return false;
  await fs.rmdir(dirPath);
  return true;
}

const MIGRATION_WAIT_MS = 15_000;

/** Use a stable lock outside the paths being renamed, so acquisition never
 * creates one side of the state pair and concurrent processes serialize. The
 * directory is per user: a unit host runs `bbx` as root (the deploy), the hub
 * user and every box user with one shared /tmp, and a directory one of them
 * made is EACCES for the next (the hub crash-looped on the per-box-units VM,
 * 2026-10-24). State is per user too, so a per-user lock serializes the same
 * processes the shared one did. */
export function migrationLockPath(identity: string): string {
  const digest = createHash("sha256").update(path.resolve(identity)).digest("hex").slice(0, 32);
  const user = process.getuid === undefined ? os.userInfo().username : String(process.getuid());
  // `BBX_OS_TMPDIR` is the temp dir a development process had before the dev
  // temp root replaced it (bin/lib/dev-tmp.ts): keying on it keeps one lock for
  // an updated checkout and an older one still on the OS default. Production
  // never sets it.
  const base = process.env.BBX_OS_TMPDIR ?? os.tmpdir();
  return path.join(base, `bbx-state-migration-locks-${user}`, `${digest}.lock`);
}

async function withMigrationLock<T>(identity: string, fn: () => Promise<T>): Promise<T> {
  return withFileLock(
    {
      lockPath: migrationLockPath(identity),
      metadata: { purpose: "state-migration", identity: path.resolve(identity) },
      waitMs: MIGRATION_WAIT_MS,
    },
    fn,
  );
}

/** Move one legacy persisted path to its canonical path, or do nothing. */
async function migratePersistedPath(oldPath: string, newPath: string): Promise<"migrated" | "unchanged"> {
  return withMigrationLock(newPath, async () => {
    const oldExists = await pathExistsStrict(oldPath, { followLinks: false });
    const newExists = await pathExistsStrict(newPath, { followLinks: false }) && !(oldExists && await removeIfEmptyDir(newPath));
    if (oldExists && newExists) throw new PersistedStateConflictError(oldPath, newPath);
    if (!oldExists) return "unchanged";
    await fs.mkdir(path.dirname(newPath), { recursive: true });
    await fs.rename(oldPath, newPath);
    return "migrated";
  });
}

/**
 * Migrate one box's hidden state directory before any state reader runs.
 *
 * Every `getBoxShape` call runs this, so it is on most request paths. With no
 * legacy path present there is nothing to migrate, and the answer needs no
 * lock: a migration in flight renames the state directory before the marker,
 * and each rename is atomic, so one legacy path stays visible until it is
 * done. Taking the lock anyway serialized concurrent requests in one process
 * behind the lock's 100 ms retry poll.
 */
export async function migrateBoxState(boxRoot: string): Promise<"migrated" | "unchanged"> {
  const [oldStateExists, oldMarkerExists] = await Promise.all([
    pathExistsStrict(path.join(boxRoot, LEGACY_BOX_STATE_DIR), { followLinks: false }), pathExistsStrict(path.join(boxRoot, LEGACY_BOX_MARKER), { followLinks: false }),
  ]);
  if (!oldStateExists && !oldMarkerExists) return "unchanged";
  return withMigrationLock(boxRoot, () => migrateBoxStateLocked(boxRoot));
}

async function migrateBoxStateLocked(boxRoot: string): Promise<"migrated" | "unchanged"> {
  const oldState = path.join(boxRoot, LEGACY_BOX_STATE_DIR);
  const newState = path.join(boxRoot, ".beebox");
  const oldMarker = path.join(boxRoot, LEGACY_BOX_MARKER);
  const newMarker = path.join(newState, "box.json");
  const [oldStateExists, oldMarkerExists, newMarkerExists] = await Promise.all([
    pathExistsStrict(oldState, { followLinks: false }), pathExistsStrict(oldMarker, { followLinks: false }), pathExistsStrict(newMarker, { followLinks: false }),
  ]);
  const newStateExists = await pathExistsStrict(newState, { followLinks: false }) && !(oldStateExists && await removeIfEmptyDir(newState));

  // Never combine state from two generations. The only exception is a
  // partial migration we can identify unambiguously: the old state directory
  // has already moved, but its marker has not yet moved into it.
  if (oldStateExists && newStateExists) throw new PersistedStateConflictError(oldState, newState);
  if (oldMarkerExists && newMarkerExists) throw new PersistedStateConflictError(oldMarker, newMarker);
  if (oldMarkerExists && newStateExists && !newMarkerExists) {
    await fs.rename(oldMarker, newMarker);
    return "migrated";
  }
  if (!oldStateExists && !oldMarkerExists) return "unchanged";
  if (oldStateExists) {
    await fs.rename(oldState, newState);
  } else {
    await fs.mkdir(newState, { recursive: true });
  }
  if (oldMarkerExists) await fs.rename(oldMarker, newMarker);
  return "migrated";
}

/** Migrate a machine-level state directory. */
export async function migrateUserState(oldDir: string, newDir: string): Promise<"migrated" | "unchanged"> {
  return migratePersistedPath(oldDir, newDir);
}
