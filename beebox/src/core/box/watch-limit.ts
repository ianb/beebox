/**
 * The bounds of a box's file watcher (`file-watcher.ts`), and which boxes'
 * watchers ran out of directory watches, for the `box-watch-limit` health
 * check.
 */

/**
 * Absolute ceiling on live directory watches for one box. A watcher is a
 * convenience for UI freshness; crossing this boundary degrades live updates
 * instead of allowing an unusually large box to exhaust the server process.
 *
 * 8,192 is the smallest per-user inotify limit a Linux kernel picks by default
 * (`fs.inotify.max_user_watches`), and above the largest box seen (5,948
 * directories, 2026-09-07). macOS uses one recursive watch per root and never
 * comes near it.
 */
export const MAX_WATCHED_DIRS = 8192;

/** Ceiling for each kind of queued bookkeeping behind frontend freshness hints. */
export const MAX_NOTIFICATION_WORK = 1024;

/**
 * Throttle window for a given `(event, path)` pair. `fs.watch` is chattier than
 * chokidar was — a single write commonly surfaces as two `change` events — and
 * every consumer treats `file-change` as a hint to refetch, so a duplicate is
 * pure waste. Throttled leading-and-trailing, never merely deduplicated: a
 * second write inside the window still produces an event when the window
 * closes, so a consumer that refetched on the first one can't be left holding
 * stale content.
 */
export const COALESCE_MS = 50;

/**
 * A watcher's bounds. Production always takes the defaults; a caller supplies
 * them so the *shape* of a bound can be exercised without materializing its
 * production magnitude. Proving that a limit of 1,024 holds costs 1,024 real
 * `fs.watch` handles, and on macOS closing each one is a blocking round-trip to
 * libuv's single FSEvents run-loop thread — measured at ~6 s for 1,024 handles
 * on a loaded machine, and super-linear in the handle count. That expense
 * exercises the platform, not this module, so a caller that only needs the
 * boundary behavior configures a small limit instead.
 */
export interface BoxWatcherLimits {
  /** Live directory watches. Defaults to {@link MAX_WATCHED_DIRS}. */
  maxWatchedDirs?: number | undefined;
  /** Queued notification bookkeeping. Defaults to {@link MAX_NOTIFICATION_WORK}. */
  maxNotificationWork?: number | undefined;
  /** Per-`(event, path)` throttle window. Defaults to {@link COALESCE_MS}. */
  coalesceMs?: number | undefined;
}

/** A watcher's resolved bounds — every field settled, none optional. */
export interface ResolvedWatcherLimits {
  maxWatchedDirs: number;
  maxNotificationWork: number;
  coalesceMs: number;
}

/** Settle a caller's partial bounds against the production defaults. */
export function resolveWatcherLimits(limits: BoxWatcherLimits): ResolvedWatcherLimits {
  return {
    maxWatchedDirs: limits.maxWatchedDirs ?? MAX_WATCHED_DIRS,
    maxNotificationWork: limits.maxNotificationWork ?? MAX_NOTIFICATION_WORK,
    coalesceMs: limits.coalesceMs ?? COALESCE_MS,
  };
}

/** A box whose watcher ran out of directory watches, and where it stopped. */
interface WatchLimitStatus {
  maxWatchedDirs: number;
  /** Box-relative directory at which new watches were refused. */
  belowPath: string;
}

/**
 * Kept for the watcher's lifetime: a watch the watcher refused is never
 * retried, so the degradation lasts until the watcher is closed.
 */
const watchLimits = new Map<string, WatchLimitStatus>();

export function recordWatchLimit(boxRoot: string, status: WatchLimitStatus): void {
  watchLimits.set(boxRoot, status);
}

export function clearWatchLimit(boxRoot: string): void {
  watchLimits.delete(boxRoot);
}

/**
 * Whether this process's watcher for `boxRoot` hit its directory limit. Null
 * when it has not, and also when this process runs no watcher (the CLI).
 */
export function watchLimitStatus(boxRoot: string): WatchLimitStatus | null {
  return watchLimits.get(boxRoot) ?? null;
}
