/**
 * Lazy, idempotent per-box file watcher.
 *
 * Watches a box root and emits `file-change` events onto its EventBus so the UI
 * can react to agent edits. One watcher per box root, started on first request
 * and shared thereafter — previously this lived inline in the SSE route, but the
 * WebSocket `events.subscribe` path needs it just as much, so it's extracted to
 * a place both transports (and, after the SSE route is retired, only the
 * subscription) can start it.
 *
 * **Watches directories, never individual files.** This used to be chokidar,
 * which calls `fs.watch()` once per *file* — and on macOS a file watch holds an
 * open read descriptor on that file for as long as it lives. On a box with
 * ~9.4k files that pinned ~9.4k FDs in `bbx serve`, pushing the process past
 * macOS's legacy per-process `OPEN_MAX` of 10240, past which *every* spawn in
 * the process fails with `EBADF` — so the chat agent could no longer start at
 * all (see issues/closed/bugs/2026-08-03-intermittent-spawn-ebadf-sdk-chat-run.md).
 * Watching directories instead costs **zero** FDs on macOS (the kernel serves
 * them from FSEvents) and ~7x fewer inotify watches on Linux, while still
 * reporting every child add/change/unlink.
 *
 * **One recursive watch per root on macOS; one watch per directory elsewhere.**
 * A box with an image card per photo has thousands of `.attach` directories, so
 * a watch for each passes any reasonable ceiling
 * (issues/closed/bugs/2026-09-07-box-watcher-ceiling-leaves-attach-scopes-unwatched.md).
 * On macOS `fs.watch(root, { recursive: true })` is a single FSEvents stream and
 * needs no ceiling. It cannot skip the high-churn trees below, so their events
 * arrive and are dropped here; 20,000 of them cost about 25 ms (measured
 * 2026-12-26). On Linux Node's recursive watch is one inotify watch per entry
 * underneath, and loses a file replaced by rename, so the directory-by-directory
 * walk and its ceiling stay there.
 */

import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import type { EventBus } from "../event-bus/core.js";
import { FileChangeThrottle } from "../../lib/file-change-throttle.js";
import { BOX_DIRS } from "../../lib/paths/core.js";
import { isPublicationBuildOutputPath } from "../../shared/attach-path.js";
import { errnoCode } from "../../shared/error-guards.js";
import { clearWatchLimit, recordWatchLimit, resolveWatcherLimits, type BoxWatcherLimits, type ResolvedWatcherLimits } from "./watch-limit.js";

const watchers = new Map<string, BoxWatcher>();

const DOT_SEGMENT = /(^|[/\\])\../;

/**
 * High-churn or bulk, never-live-rendered trees that would otherwise eat a watch
 * per subdirectory (_bookkeeping/procedure/runs/ alone exhausted the server's
 * inotify limit on 2026-06-11). The archive changes only when something is
 * filed, but every filed item's `.attach` folder costs a watch: on a box with
 * ~1,360 archive folders (2026-10-27) it alone passed MAX_WATCHED_DIRS and
 * froze live updates for ordinary content.
 */
const HIGH_CHURN_DIRS = [BOX_DIRS.procedureRuns, BOX_DIRS.trash, path.posix.dirname(BOX_DIRS.archiveDone)];

/** Watch one directory: `fs.watch` in production, reduced to what this module uses. */
export type WatchDir = (dir: string, listener: (event: string, filename: string | Buffer | null) => void) => { close(): void; on(event: "error", listener: (error: Error) => void): unknown };

/** Everything {@link ensureBoxWatcher} needs beyond the box root. */
export interface EnsureBoxWatcherOptions extends BoxWatcherLimits {
  eventBus: EventBus;
  /** Additional authored-code directories outside `boxRoot` to watch. */
  additionalRoots?: Array<{ path: string; eventPathPrefix: string }>;
  /** Replaces the per-directory `fs.watch`, on every platform; tests fire events on demand instead of awaiting the platform. */
  watchDir?: WatchDir | undefined;
  /** Replaces the recursive `fs.watch` of a whole root, on every platform. Its `filename` is relative to that root. */
  watchTree?: WatchDir | undefined;
}

/** A watched directory: its watcher, plus the inode it was watching. */
interface WatchedDir {
  watcher: ReturnType<WatchDir>;
  /** Identifies the directory across a replace — see `reconcile`. */
  ino: number;
}

/** What {@link ensureBoxWatcher} hands back to a caller that wants to observe. */
export interface BoxWatcherHandle {
  /** Resolves when the initial recursive walk has installed every watch. */
  ready: Promise<void>;
  /** Box-relative paths of every watched directory, sorted (`.` is the root). A recursive watch counts as its root alone. */
  watchedDirs(): string[];
  /** Resolves when every reconcile queued so far has finished. For tests. */
  settled(): Promise<void>;
}

/** One box root's directory watches, plus the throttling state for its emits. */
class BoxWatcher implements BoxWatcherHandle {
  private readonly dirs = new Map<string, WatchedDir>();
  /** Directories with a reserved budget slot while their lstat/watch is pending. */
  private readonly pendingDirs = new Map<string, symbol>();
  private readonly throttle: FileChangeThrottle;
  /** Recursive watch only: directories whose contents were announced, by inode. */
  private readonly announcedDirs = new Map<string, number>();
  private closed = false;
  private limitReported = false;
  private pendingReconciles = 0;
  /**
   * Read `closed` through a call, not the field. Every check after an `await`
   * needs to re-read it (close can land mid-walk), and control-flow narrowing
   * would otherwise treat the field as still-false and flag the re-check dead.
   */
  private isClosed(): boolean { return this.closed; }
  /** Serializes reconciles so two renames of one path can't interleave. */
  private reconciling: Promise<void> = Promise.resolve();
  /** Set by `ensureBoxWatcher` to the initial walk; resolved for a fresh instance. */
  ready: Promise<void> = Promise.resolve();

  private readonly limits: ResolvedWatcherLimits;
  private readonly roots: Array<{ path: string; eventPathPrefix: string }>;
  /** The recursive watch to use, or null for one watch per directory. */
  private readonly watchTree: WatchDir | null;

  constructor(private readonly boxRoot: string, private readonly opts: EnsureBoxWatcherOptions) {
    this.limits = resolveWatcherLimits(opts);
    this.throttle = new FileChangeThrottle({
      boxRoot,
      eventBus: opts.eventBus,
      maxWindows: this.limits.maxNotificationWork,
      windowMs: this.limits.coalesceMs,
    });
    this.roots = [
      { path: boxRoot, eventPathPrefix: "" },
      ...(opts.additionalRoots ?? []),
    ];
    const platformTree: WatchDir | null = process.platform === "darwin" && opts.watchDir === undefined
      ? (root, listener) => fs.watch(root, { recursive: true }, listener)
      : null;
    this.watchTree = opts.watchTree ?? platformTree;
  }

  /** Install every watch. Resolves when the box is covered, or as far as the ceiling allows. */
  async start(): Promise<void> {
    await Promise.all(this.roots.map(async (root) => {
      if (this.watchTree === null) await this.addDir(root.path);
      else this.watch(root.path, { using: this.watchTree, ino: 0 });
    }));
  }

  /** Open one watch and record it, or report the refusal. `full`: the kernel allows no more watches; `skipped`: only this one failed. */
  private watch(dir: string, opts: { using: WatchDir; ino: number }): "watching" | "full" | "skipped" {
    let watcher: ReturnType<WatchDir>;
    try {
      watcher = opts.using(dir, (event, filename) => {
        this.onEvent(dir, { event, filename });
      });
    } catch (e: unknown) {
      const code = errnoCode(e);
      if (code === "ENOSPC") {
        // The kernel's per-user inotify limit, below our own ceiling.
        this.reportWatchLimit(dir, this.dirs.size);
        return "full";
      }
      if (code !== "ENOENT" && code !== "ENOTDIR") {
        // ENOENT/ENOTDIR: the directory went away mid-walk. Anything else is
        // worth seeing — a watch we silently dropped is a dead region of the UI.
        console.warn(`[box-watcher] cannot watch ${path.relative(this.boxRoot, dir)}:`, e);
      }
      return "skipped";
    }
    watcher.on("error", (error) => {
      console.error(`[box-watcher] watch error on ${path.relative(this.boxRoot, dir)}:`, error);
      this.dropSubtree(dir);
    });
    this.dirs.set(dir, { watcher, ino: opts.ino });
    return "watching";
  }

  private rootFor(absPath: string): { path: string; eventPathPrefix: string } | null {
    return this.roots.find((root) => absPath === root.path || absPath.startsWith(root.path + path.sep)) ?? null;
  }

  /** Whether `absPath` is excluded from watching and from emission. */
  private ignored(absPath: string): boolean {
    const root = this.rootFor(absPath);
    if (root === null) return true;
    const rel = path.relative(root.path, absPath);
    // Dot-segments, dependency trees, and publication build output are not box
    // content. Nor are the side files of an atomic write and a file lock, named
    // from the file they protect: `<file>.tmp-<pid>-<hex>` (`lib/atomic-write.ts`),
    // and `<file>.lock`, its `.lock.guard` directory, and its `.lock.<hex>.tmp`
    // sidecar write (`lib/file-lock.ts`). One locked state write touches all of
    // them at once, and a view that refreshes per event would fetch once for each.
    if (DOT_SEGMENT.test(rel) || /\.tmp-\d+-[\da-f]+$|\.lock(\.guard|\.[\da-f]+\.tmp)?$/.test(rel) || /(^|[/\\])node_modules([/\\]|$)/.test(rel) || isPublicationBuildOutputPath(rel.split(path.sep).join("/"))) return true;
    return root.path === this.boxRoot && HIGH_CHURN_DIRS.some((dir) => rel === dir || rel.startsWith(dir + path.sep));
  }

  /** Reserve one of the bounded watch slots before the first filesystem await. */
  private reserveDir(dir: string, reservation: symbol): boolean {
    if (this.closed || this.dirs.has(dir) || this.pendingDirs.has(dir) || this.ignored(dir)) return false;
    if (this.dirs.size + this.pendingDirs.size >= this.limits.maxWatchedDirs) {
      this.reportWatchLimit(dir, this.limits.maxWatchedDirs);
      return false;
    }
    this.pendingDirs.set(dir, reservation);
    return true;
  }

  /** Report directory-watch degradation once per watcher lifetime. */
  private reportWatchLimit(dir: string, limit: number): void {
    if (this.limitReported) return;
    this.limitReported = true;
    recordWatchLimit(this.boxRoot, {
      maxWatchedDirs: limit,
      belowPath: path.relative(this.boxRoot, dir),
    });
    console.error(
      `[box-watcher] directory watch limit of ${limit.toLocaleString("en-US")} reached for ${this.boxRoot}; ` +
        `live updates below ${path.relative(this.boxRoot, dir)} are disabled`,
    );
  }

  /** Release `dir` only when this walk still owns its reservation. */
  private releaseReservation(dir: string, reservation: symbol): void {
    if (this.pendingDirs.get(dir) === reservation) this.pendingDirs.delete(dir);
  }

  /**
   * Whether the watch budget is full. A full notification budget does not stop a
   * walk: it empties again in a moment, but a directory left unwatched stays so.
   */
  private watchBudgetExhausted(dir: string): boolean {
    const full = this.dirs.size + this.pendingDirs.size >= this.limits.maxWatchedDirs;
    if (full) this.reportWatchLimit(dir, this.limits.maxWatchedDirs);
    return full;
  }

  /** Keep a usable stat, or release a reservation superseded while awaiting lstat. */
  private usableReservedStat(
    dir: string,
    opts: { reservation: symbol; stat: fs.Stats | null },
  ): fs.Stats | null {
    const { reservation, stat } = opts;
    const unusable =
      stat === null ||
      !stat.isDirectory() ||
      this.isClosed() ||
      this.dirs.has(dir) ||
      this.pendingDirs.get(dir) !== reservation;
    if (unusable) {
      this.releaseReservation(dir, reservation);
      return null;
    }
    return stat;
  }

  /**
   * Watch `dir` and its descendants breadth-first. The iterative, sequential
   * walk keeps transient work bounded and gives shallow box areas priority
   * when the watch budget cannot cover the whole tree.
   *
   * With `emitDiscovered`, every entry the walk finds is announced. That is for
   * a directory that appeared at runtime: it may already hold files, written
   * before this watch existed, and nothing else will ever report them.
   */
  async addDir(dir: string, opts?: { emitDiscovered: boolean }): Promise<void> {
    const reservation = Symbol("box-watcher-walk");
    if (!this.reserveDir(dir, reservation)) return;
    const queue = [dir];

    try {
      for (const current of queue) {
        // Read the inode before watching so `reconcile` can tell a replaced
        // directory from the same one being touched again.
        const foundStat = await fsp.lstat(current).catch(() => null);
        const stat = this.usableReservedStat(current, { reservation, stat: foundStat });
        if (stat === null) continue;

        const outcome = this.watch(current, { using: this.opts.watchDir ?? fs.watch, ino: stat.ino });
        this.releaseReservation(current, reservation);
        if (outcome === "full") return;
        if (outcome === "skipped") continue;

        try {
          const entries = await fsp.opendir(current);
          for await (const entry of entries) {
            // A rename may have replaced this inode while directory iteration
            // was pending. Its reconcile owns the replacement walk.
            if (this.dirs.get(current)?.ino !== stat.ino) break;
            // Symlinked directories are deliberately not followed: a box may
            // link outside itself (or into itself), and a cycle would walk forever.
            const child = path.join(current, entry.name);
            if (this.ignored(child)) continue;
            if (opts?.emitDiscovered === true) this.emit("rename", child);
            if (entry.isDirectory() && this.reserveDir(child, reservation)) {
              queue.push(child);
            }
            if (this.watchBudgetExhausted(current)) break;
          }
        } catch (e: unknown) {
          if (errnoCode(e) !== "ENOENT" && errnoCode(e) !== "ENOTDIR") {
            console.warn(`[box-watcher] cannot list ${path.relative(this.boxRoot, current)}:`, e);
          }
        }
      }
    } finally {
      // An unexpected error must not strand reservations and silently shrink
      // the effective watch budget for the rest of this watcher lifetime.
      for (const queued of queue) this.releaseReservation(queued, reservation);
    }
  }

  /**
   * Stop watching `dir` **and everything under it**. Dropping only the named
   * directory would strand its descendants' watches on inodes that are gone (an
   * `mv` or `git checkout` moves a whole subtree at once), and those stale
   * entries would then make `addDir` treat a recreated path as already-watched
   * and skip it — blinding that subtree until a restart.
   */
  private dropSubtree(dir: string): void {
    const prefix = dir + path.sep;
    for (const pending of this.pendingDirs.keys()) {
      if (pending === dir || pending.startsWith(prefix)) this.pendingDirs.delete(pending);
    }
    for (const [watched, entry] of this.dirs) {
      if (watched !== dir && !watched.startsWith(prefix)) continue;
      this.dirs.delete(watched);
      entry.watcher.close();
    }
  }

  /**
   * Handle one raw `fs.watch` event on a watched directory. `filename` is the
   * changed child, or null when the platform could not name it (a rare macOS
   * case) — then the directory itself is the best available report.
   */
  private onEvent(dir: string, raw: { event: string; filename: string | Buffer | null }): void {
    if (this.closed) return;
    const { event, filename } = raw;
    const absPath =
      filename === null ? dir : path.join(dir, typeof filename === "string" ? filename : filename.toString());
    if (this.ignored(absPath)) return;

    // A `rename` is a create, a delete, or a replace — including a whole
    // subtree swapped out under one path.
    if (event === "rename") this.reconcile(absPath);

    this.emit(event, absPath);
  }

  /**
   * Bring the watches for `absPath` back in line with what is on disk.
   * Serialized, so two renames of the same path can't interleave a drop with an
   * add and leave the subtree half-watched.
   */
  private reconcile(absPath: string): void {
    if (this.pendingReconciles >= this.limits.maxNotificationWork) {
      this.throttle.reportLimit();
      return;
    }
    this.pendingReconciles++;
    this.reconciling = this.reconciling
      .then(async () => {
        if (this.isClosed()) return;
        if (this.watchTree !== null) {
          await this.announceArrived(absPath);
          return;
        }
        // `lstat`, not `stat`: a symlink must not be followed here either, or a
        // link planted at runtime would pull an arbitrary outside tree into the
        // watch set — the initial walk refuses them, and the two must agree.
        const stat = await fsp.lstat(absPath).catch(() => null);
        const existing = this.dirs.get(absPath);
        if (stat === null || !stat.isDirectory()) {
          // Gone, or replaced by a non-directory. A no-op for an ordinary file.
          if (existing) this.dropSubtree(absPath);
          return;
        }
        // Same directory we already watch, merely touched: the watch is live
        // and its subtree is intact, so leave it alone. Comparing inodes (not
        // just the path) is what keeps an ordinary rename inside a watched
        // directory from tearing down and rebuilding its whole subtree.
        if (existing && existing.ino === stat.ino) return;
        // A new directory, or a different inode at a path we were watching —
        // the old watches point at something that is no longer here.
        if (existing) this.dropSubtree(absPath);
        await this.addDir(absPath, { emitDiscovered: true });
      })
      .catch((e: unknown) => {
        console.warn(`[box-watcher] reconciling ${path.relative(this.boxRoot, absPath)} failed:`, e);
      })
      .finally(() => {
        this.pendingReconciles--;
      });
  }

  /**
   * Recursive watch only: announce what a directory already held when it
   * appeared. Moving a populated tree into the box is one event, for the tree's
   * top; nothing else reports its files. A directory made and then filled does
   * report them, and the throttle folds the repeats together. Bounded by the
   * notification budget: entries past it could only be dropped.
   */
  private async announceArrived(absPath: string): Promise<void> {
    if (this.announcedDirs.size >= this.limits.maxNotificationWork) this.announcedDirs.clear();
    for (const queue = [absPath]; queue.length > 0;) {
      const dir = queue.shift() ?? absPath;
      // `lstat`: a symlink must not pull an outside tree in.
      const stat = await fsp.lstat(dir).catch(() => null);
      if (stat === null || !stat.isDirectory()) {
        this.forgetAnnounced(dir);
        continue;
      }
      const announced = this.announcedDirs.get(dir);
      if (announced === stat.ino) continue;
      if (announced !== undefined) this.forgetAnnounced(dir);
      this.announcedDirs.set(dir, stat.ino);
      const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (this.isClosed()) return;
        const child = path.join(dir, entry.name);
        if (this.ignored(child)) continue;
        this.emit("rename", child);
        if (this.throttle.isFull()) {
          this.throttle.reportLimit();
          return;
        }
        if (entry.isDirectory()) queue.push(child);
      }
    }
  }

  /**
   * Forget `dir` and everything below it, once it is gone or replaced. The tree
   * can change while it is outside the box, where no event comes from, and its
   * directories keep their inodes when it is moved back.
   */
  private forgetAnnounced(dir: string): void {
    const prefix = dir + path.sep;
    for (const announced of this.announcedDirs.keys()) {
      if (announced === dir || announced.startsWith(prefix)) this.announcedDirs.delete(announced);
    }
  }

  /** Emit a throttled `file-change` for `absPath`, under its root's event prefix. */
  private emit(event: string, absPath: string): void {
    const root = this.rootFor(absPath);
    if (root === null) return;
    const localPath = path.relative(root.path, absPath);
    this.throttle.emit(event, root.eventPathPrefix ? path.join(root.eventPathPrefix, localPath) : localPath);
  }

  /** Box-relative paths of every watched directory, sorted. For tests. */
  watchedDirs(): string[] {
    return [...this.dirs.keys()].map((dir) => path.relative(this.boxRoot, dir) || ".").toSorted();
  }

  /** Resolves once every reconcile queued so far has run. For tests. */
  async settled(): Promise<void> {
    await this.reconciling;
  }

  close(): void {
    this.closed = true;
    this.pendingDirs.clear();
    // Map iteration tolerates deletion: dirs a dropSubtree already removed are skipped.
    for (const dir of this.dirs.keys()) this.dropSubtree(dir);
    this.throttle.close();
  }
}

/**
 * Ensure a watcher is running for `boxRoot`. Idempotent — the second and later
 * calls for the same root are no-ops, so every subscriber can call it on start.
 * Dotfiles (.git, .beebox, …) and high-churn internal trees are excluded
 * so internal churn doesn't surface as file changes or consume watches.
 *
 * Returns the box's watcher handle — the map entry is installed synchronously,
 * so a concurrent caller can't start a second walk. Production callers ignore
 * the return value and let the initial tree walk (`ready`) run in the
 * background; a caller that must observe a settled watcher awaits `ready`.
 *
 * Idempotency covers the options too: the first call for a root fixes that
 * watcher's bus and bounds, and a later call's options are ignored.
 */
export function ensureBoxWatcher(boxRoot: string, opts: EnsureBoxWatcherOptions): BoxWatcherHandle {
  const existing = watchers.get(boxRoot);
  if (existing) return existing;
  const watcher = new BoxWatcher(boxRoot, opts);
  watchers.set(boxRoot, watcher);
  watcher.ready = watcher.start().catch((e: unknown) => {
    console.error(`[box-watcher] initial walk of ${boxRoot} failed:`, e);
  });
  return watcher;
}

/** Stop and forget a box's watcher (server shutdown). */
export async function closeBoxWatcher(boxRoot: string): Promise<void> {
  const watcher = watchers.get(boxRoot);
  if (!watcher) return;
  watchers.delete(boxRoot);
  clearWatchLimit(boxRoot);
  watcher.close();
}
