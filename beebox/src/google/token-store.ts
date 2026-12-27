/**
 * Google OAuth token storage — the on-disk credential record and every read or
 * write of it. The OAuth2 *client* built from these tokens lives in
 * `google-auth.ts`; this file knows only about the file.
 *
 * Storage: the BBX_GOOGLE_TOKENS_FILE env var (preferred); on a unit host,
 * where each box is its own user, the box user's own
 * `~/.config/beebox/google-tokens.json` beside its secret store; else per-box
 * _config/connectors/google.secret.json (legacy fallback, inside the box tree
 * the agent works in). With the env var, ONE refresh token is shared by
 * gmail/calendar/drive across every box that names the file — which is why the
 * "this grant is dead" state lives here, with the credential, rather than in
 * per-connector or per-box state. See plan:google-auth-reauth-health.
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { writeFileAtomic } from "../lib/atomic-write.js";
import { errnoCode } from "../shared/error-guards.js";
import { getBoxDir } from "../lib/paths/core.js";
import { withCardLock } from "../lib/card-lock.js";
import { requestScopedLock, withFileLock } from "../lib/file-lock.js";
import { getBoxTimeISO } from "../lib/time.js";
import { onUnitHost } from "../lib/unit-host.js";

class NoTokenStoragePathError extends Error {
  constructor() {
    super("No token storage path: set BBX_GOOGLE_TOKENS_FILE or provide boxRoot");
    this.name = "NoTokenStoragePathError";
  }
}

/**
 * Thrown when the token file stays cross-process-locked past the retry budget —
 * real contention (another process holding it for seconds), not the transient
 * collisions the retry loop absorbs.
 */
class GoogleTokenLockError extends Error {
  readonly lockPath: string;
  constructor(lockPath: string) {
    super(`Google token lock could not be acquired: ${lockPath}`);
    this.name = "GoogleTokenLockError";
    this.lockPath = lockPath;
  }
}

/**
 * Thrown when the token file exists but can't be read or parsed inside a
 * read-modify-write. It FAILS THE WRITE rather than starting from `{}`: a
 * truncated file (a crash mid-write, before this store wrote atomically) would
 * otherwise be silently replaced by whatever single field the current update
 * carries, wiping the refresh token shared by gmail/calendar/drive across every
 * box on the server. There is no safe automatic recovery — a corrupt token
 * store is a human problem, and re-authorizing is the fix. Distinct from a
 * genuinely-absent file (ENOENT → start fresh), which is the legitimate
 * first-run case.
 */
class GoogleTokenStoreCorruptError extends Error {
  readonly storePath: string;
  constructor(filePath: string, options: { cause: unknown }) {
    super(
      `Google token store at ${filePath} exists but could not be read or parsed. ` +
        "Refusing to overwrite it — inspect or remove the file by hand, then re-authorize.",
      options,
    );
    this.name = "GoogleTokenStoreCorruptError";
    this.storePath = filePath;
  }
}

const LOCK_WAIT_MS = 5_000;

export interface GoogleTokens {
  refreshToken?: string;
  accessToken?: string;
  tokenExpiry?: string;
  /**
   * Set when a token refresh failed with `invalid_grant` — the grant itself is
   * dead (expired or revoked) and only a fresh authorization fixes it.
   */
  needsReauthSince?: string;
  /** Short reason from the failing refresh, for the health message. */
  reauthReason?: string;
  /** Last time the grant was known good (a real refresh, or the daily probe). */
  authCheckedAt?: string;
}

export function legacySecretPath(boxRoot: string): string {
  return path.join(getBoxDir(boxRoot, "connectors"), "google.secret.json");
}

/**
 * The token file outside any box tree: BBX_GOOGLE_TOKENS_FILE, else on a unit
 * host the box user's home (the hub leaves the variable out of `box.env`, so
 * the hub's own file never reaches a box). Null on a machine with neither.
 */
export function centralTokenPath(): string | null {
  const configured = process.env.BBX_GOOGLE_TOKENS_FILE;
  if (configured !== undefined && configured !== "") return configured;
  return onUnitHost() ? path.join(os.homedir(), ".config", "beebox", "google-tokens.json") : null;
}

/** Whether other boxes on this machine may use the same token file: only BBX_GOOGLE_TOKENS_FILE names one for all. */
export function googleTokensShared(): boolean {
  const configured = process.env.BBX_GOOGLE_TOKENS_FILE;
  return configured !== undefined && configured !== "";
}

/**
 * The record a first write to the central file starts from: the box's in-tree
 * file, so a refresh that carries only an access token does not create a
 * central record without the refresh token the box still holds in its tree.
 */
function seedPathFor(targetPath: string, boxRoot: string | undefined): string | undefined {
  if (boxRoot === undefined) return undefined;
  const legacy = legacySecretPath(boxRoot);
  return legacy === targetPath ? undefined : legacy;
}

/**
 * Resolve the file a token write lands in — the centralized path when
 * configured, else the per-box legacy file. Null when neither is available.
 */
function googleTokenWritePath(boxRoot?: string): string | null {
  return centralTokenPath() || (boxRoot ? legacySecretPath(boxRoot) : null);
}

/**
 * Load Google tokens from disk. Checks centralized path first, then
 * falls back to per-box google.secret.json for backward compatibility.
 */
export async function loadGoogleTokens(boxRoot?: string): Promise<GoogleTokens | null> {
  // Try centralized file first
  const central = centralTokenPath();
  if (central) {
    try {
      const content = await fs.readFile(central, "utf-8");
      return JSON.parse(content);
    } catch (e) {
      // Usually the file doesn't exist yet; fall through to the legacy
      // location. Log at debug so a real read/parse error is still visible.
      if (errnoCode(e) !== "ENOENT") {
        console.debug("Could not read centralized Google tokens file, falling back:", e);
      }
    }
  }

  // Fall back to per-box legacy file
  if (boxRoot) {
    try {
      const content = await fs.readFile(legacySecretPath(boxRoot), "utf-8");
      return JSON.parse(content);
    } catch (e) {
      // No legacy tokens file (or it's unreadable) — treat as "no tokens".
      // Log at debug so a real read/parse error is still visible.
      if (errnoCode(e) !== "ENOENT") {
        console.debug("Could not read legacy Google tokens file:", e);
      }
      return null;
    }
  }

  return null;
}

/**
 * The read half of a token read-modify-write, FAIL-CLOSED.
 *
 * ENOENT is the only tolerated failure (no tokens yet — merge into `{}`).
 * Anything else — an I/O error, a permissions problem, or JSON that doesn't
 * parse — throws {@link GoogleTokenStoreCorruptError} and leaves the file
 * untouched. This deliberately does NOT mirror `loadGoogleTokens`, which may
 * degrade to "no tokens" because it only ever reads; a *writer* that degrades
 * the same way destroys the credential it failed to read.
 */
async function readTokensForUpdate(targetPath: string, seedPath: string | undefined): Promise<GoogleTokens> {
  let content: string;
  try {
    content = await fs.readFile(targetPath, "utf-8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw new GoogleTokenStoreCorruptError(targetPath, { cause: e });
    return seedPath === undefined ? {} : readTokensForUpdate(seedPath, undefined);
  }
  try {
    return JSON.parse(content);
  } catch (e) {
    throw new GoogleTokenStoreCorruptError(targetPath, { cause: e });
  }
}

/**
 * Serialized read-modify-write on the token file, with BOTH locks.
 *
 * `withCardLock` (in-process) is the OUTER lock and the cross-process file lock
 * is the INNER one, on a SIBLING `<tokens>.lock` path — the layering and the
 * reasoning behind it are documented on `updateTransientState` in
 * `transient-state.ts`. The cross-process half is load-bearing here because
 * under `bbx hub` every box is its own process: a `needsReauth` flag written by
 * one box's connector can race the clear written by another box's OAuth
 * callback, and a lost update there would leave a stale "reconnect" nag.
 */
async function updateGoogleTokens(
  file: { targetPath: string; seedPath: string | undefined },
  update: (existing: GoogleTokens) => GoogleTokens,
): Promise<void> {
  const { targetPath, seedPath } = file;
  const lockPath = `${targetPath}.lock`;
  // Request-scoped: a short critical section whose callers fail fast (~5 s
  // retry budget), so a crashed holder must clear in seconds, not minutes.
  const lock = requestScopedLock(lockPath);
  await withCardLock(targetPath, async () => {
    await fs.mkdir(path.dirname(lockPath), { recursive: true });
    // A holder here is ANOTHER process: withCardLock already serialized ours.
    await withFileLock(
      {
        lockPath: lock,
        metadata: { purpose: "google-tokens" },
        waitMs: LOCK_WAIT_MS,
        timeoutError: () => new GoogleTokenLockError(lockPath),
      },
      async () => {
        const existing = await readTokensForUpdate(targetPath, seedPath);
        await writeFileAtomic(targetPath, {
          content: JSON.stringify(update(existing), null, 2),
          mode: 0o600,
        });
      },
    );
  });
}

/**
 * Save Google tokens. Writes to centralized path if configured,
 * otherwise falls back to per-box path.
 *
 * An update carrying a fresh access or refresh token is proof the grant works,
 * so it also CLEARS any `needsReauth` state and stamps `authCheckedAt`. Both
 * the OAuth callback and the auto-refresh `tokens` listener go through here, so
 * repair can't be forgotten by a new call path.
 */
export async function saveGoogleTokens(
  updates: Partial<GoogleTokens>,
  opts?: { boxRoot?: string },
): Promise<void> {
  const { boxRoot } = opts ?? {};
  const targetPath = googleTokenWritePath(boxRoot);
  if (!targetPath) {
    throw new NoTokenStoragePathError();
  }

  const provesGrantWorks = !!(updates.accessToken || updates.refreshToken);
  await updateGoogleTokens({ targetPath, seedPath: seedPathFor(targetPath, boxRoot) }, (existing) => {
    const merged = { ...existing, ...updates };
    if (provesGrantWorks) {
      delete merged.needsReauthSince;
      delete merged.reauthReason;
      merged.authCheckedAt = getBoxTimeISO(boxRoot);
    }
    return merged;
  });
}

/**
 * Record that the stored grant is dead — a refresh came back `invalid_grant`,
 * so only a fresh authorization will fix it. Idempotent: an existing
 * `needsReauthSince` is preserved so the health message and the notification
 * latch both keep pointing at when the breakage actually started.
 */
export async function markGoogleAuthDead(opts: {
  boxRoot?: string | undefined;
  reason: string;
}): Promise<void> {
  const targetPath = googleTokenWritePath(opts.boxRoot);
  if (!targetPath) {
    throw new NoTokenStoragePathError();
  }
  const nowIso = getBoxTimeISO(opts.boxRoot);
  await updateGoogleTokens({ targetPath, seedPath: seedPathFor(targetPath, opts.boxRoot) }, (existing) => ({
    ...existing,
    needsReauthSince: existing.needsReauthSince ?? nowIso,
    reauthReason: opts.reason,
    authCheckedAt: nowIso,
  }));
}
