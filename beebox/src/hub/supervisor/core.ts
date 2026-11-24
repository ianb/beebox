/**
 * Per-box process supervision for `bbx hub` (Track D, chunk D1 in
 * `plan:boxes-as-packages-v2`). Adapted from the monorepo dev
 * router's spawn/readiness/teardown mechanics (`../../../workstreams-app/src/router/router.ts`,
 * `startWorktree`/`onChildExit`/`stopWorktree`), productized as engine code:
 * no lazy-start or idle-shutdown (hub children are resident — schedulers and
 * webhooks want them up), no worktree/Vite concept, and it adds crash-loop
 * backoff, which the router never needed (a broken worktree just parks
 * "failed" until a human clicks retry; an unattended hub box needs to retry
 * itself, within limits).
 *
 * This module is the ONLY thing that knows a box's endpoint is currently "a
 * child process this supervisor spawned" — it implements `EndpointProvider`
 * (`./endpoints.js`) so `./hub-server.ts` never needs to know that.
 */

import { BoxMaintenanceError } from "../../lib/box-maintenance-error.js";
import { installReloadHandler } from "./supervised-reload.js";
import * as path from "node:path";
import type { HubConfig, BoxEntry } from "../config.js";
import { HubState } from "./state.js";
import { invariant } from "../../shared/invariant.js";
import type { Endpoint, EndpointProvider } from "../endpoints.js";
import { killGroup, killAfterGrace, BOX_KILL_GRACE_MS, waitForExit } from "../child-process-utils.js";
import { errorMessage } from "../../shared/error-guards.js";
import { buildChildEnv } from "./child-env.js";
import { forwardChildOutput } from "./child-output-log.js";
import { boxHasPendingSchedules } from "./pending-schedules.js";
import { evaluateLazyIdle, keepSetSlugs, type IdleOutcome } from "./lazy-idle.js";
// prettier-ignore
import { MAX_CONSECUTIVE_FAILURES, BASE_BACKOFF_MS, UNHEALTHY_RETRY_MS, retryAfterClosure, retryAfterFailure, unhealthyWarning, type RetryTiming } from "./crash-backoff.js";
// prettier-ignore
import { type ChildProc, type SpawnChildFn, type CheckReadyFn, defaultSpawnChild, defaultCheckReady, spawnBoxChild } from "./child-spawn.js";
import { probeChildWorkHold, relayWorkHold, type ChildWorkAnswer } from "./work-hold-probe.js";
import type { WorkHold } from "../../lib/work-hold-contract.js";
import { runtimeStatus, type BoxRunStatus, type BoxRuntimeStatus, type LaunchTiming } from "../box-status.js";

// `buildChildEnv` (env allowlist) and the child-spawn primitives moved to
// sibling files to keep this one under the 300-line cap; `buildChildEnv` is
// re-exported here so existing importers (`test/hub/supervisor.test.ts`)
// don't need to change their import path. Box-path resolution is
// `requireBoxRoot` (`../lib/box-shape.js`) — the one resolver.
export { buildChildEnv };
export type { ChildProc };

export interface ManagedBox {
  slug: string;
  entry: BoxEntry;
  status: BoxRunStatus;
  child: ChildProc | undefined;
  port: number | undefined;
  restarts: number;
  consecutiveFailures: number;
  lastError: string | undefined;
  lastStart?: LaunchTiming;
  /** Guards against a stale exit/readiness event from a generation that's
   *  already been superseded by a restart -- same hazard router.ts's
   *  `onChildExit` comment describes for worktrees. */
  generation: number;
  restartTimer: NodeJS.Timeout | undefined;
  /**
   * Set to the generation number `launch()`'s own readiness-timeout catch
   * block just killed, right before it calls `killGroup()` -- so when that
   * kill's "exit" event later fires (same generation, since a restart
   * hasn't started yet), `onChildExit` recognizes the failure was already
   * recorded and a restart already scheduled, instead of double-counting
   * both and scheduling a second, overlapping child. Cleared once consumed.
   */
  expectedExitGeneration: number | undefined;
  /** Lazy mode only. Set while a cold-start is in flight, so concurrent
   *  requests for the same slug (`ensureRunning`) await the SAME launch
   *  instead of each spawning their own child -- the exact "atomic
   *  register-then-await" hazard `workstreams-app/src/router/server/listener.ts`'s `ensureRunning` comment
   *  documents for worktrees. Cleared once the launch settles. */
  startPromise: Promise<void> | undefined;
  /** Lazy mode only. Last time an HTTP request touched this box (WS
   *  upgrades never count -- see `hub-server.ts`). Drives the idle timer. */
  lastActivity: number | undefined;
  idleTimer: NodeJS.Timeout | undefined;
  reloadPromise?: Promise<void>;
}

export interface SupervisorOptions {
  config: HubConfig;
  /**
   * Handed to every spawned child via `BBX_HUB_SECRET` (Track D, chunk D2) --
   * the per-boot secret that gates the hub-injected identity headers a box
   * trusts in hub mode. See `src/webapp/auth.ts`'s
   * `isHubMode`/`resolveRequestIdentity`.
   */
  hubSecret: string;
  /** Injectable child spawner -- real `execa` (`defaultSpawnChild`) unless
   *  a test overrides it. See `SpawnChildFn`. */
  spawnChild?: SpawnChildFn;
  /** Injectable readiness probe -- real `waitForHttp` (`defaultCheckReady`)
   *  unless a test overrides it. See `CheckReadyFn`. */
  checkReady?: CheckReadyFn;
  /** Injectable clock (defaults to `Date.now`), shared with `HubState`, so
   *  tests can drive idle/keep-set ordering deterministically instead of
   *  waiting out real timers. See `test/hub/supervisor.test.ts`. */
  now?: () => number;
  /**
   * First crash-loop retry delay, defaulting to {@link BASE_BACKOFF_MS}.
   * Injectable for the same reason as `now`: a test that drives a launch
   * failure has a LIVE retry timer running behind its assertions, and at the
   * production 1s it only has to spend a second anywhere later in the block —
   * one slow `makeTmpBox`, one loaded machine — for the retry to land and
   * change `restarts` out from under it. A test that isn't exercising the
   * backoff sets this past its own runtime so it isn't racing a timer it
   * doesn't care about.
   */
  baseBackoffMs?: number;
  /** Retry interval for an unhealthy box, defaulting to {@link UNHEALTHY_RETRY_MS}. */
  unhealthyRetryMs?: number;
  /** Injectable work-hold probe -- a real HTTP ask (`probeChildWorkHold`) unless a test overrides it. */
  probeWorkHold?: (endpoint: Endpoint, hubSecret: string) => Promise<ChildWorkAnswer>;
}

/**
 * Owns one child process per configured box: spawns it, waits for
 * `/healthz` to answer, restarts it with backoff on unexpected exit (fast up
 * to `MAX_CONSECUTIVE_FAILURES`, then every `UNHEALTHY_RETRY_MS`), and tears
 * every child down cleanly on `stopAll()`.
 */
export class Supervisor implements EndpointProvider {
  private readonly boxes = new Map<string, ManagedBox>();
  private readonly config: HubConfig;
  private readonly hubSecret: string;
  private readonly spawnChild: SpawnChildFn;
  private readonly checkReady: CheckReadyFn;
  private readonly now: () => number;
  private readonly retryTiming: RetryTiming;
  private readonly hubState: HubState;
  private readonly probeWorkHold: (endpoint: Endpoint, hubSecret: string) => Promise<ChildWorkAnswer>;

  constructor(options: SupervisorOptions) {
    this.probeWorkHold = options.probeWorkHold ?? probeChildWorkHold;
    this.config = options.config;
    this.hubSecret = options.hubSecret;
    this.spawnChild = options.spawnChild ?? defaultSpawnChild;
    this.checkReady = options.checkReady ?? defaultCheckReady;
    this.now = options.now ?? Date.now;
    this.retryTiming = { baseMs: options.baseBackoffMs ?? BASE_BACKOFF_MS, unhealthyMs: options.unhealthyRetryMs ?? UNHEALTHY_RETRY_MS };
    this.hubState = new HubState({ configPath: options.config.configPath, now: this.now });
    for (const [slug, entry] of Object.entries(options.config.boxes)) {
      this.boxes.set(slug, {
        slug,
        entry,
        status: "starting",
        child: undefined,
        port: undefined,
        restarts: 0,
        consecutiveFailures: 0,
        lastError: undefined,
        generation: 0,
        restartTimer: undefined,
        expectedExitGeneration: undefined,
        startPromise: undefined,
        lastActivity: undefined,
        idleTimer: undefined,
      });
    }
  }

  /**
   * Start every configured box and wait for each to answer `/healthz` (or
   * exhaust its restart budget) -- UNLESS `config.lazy` is set, in which
   * case nothing is spawned here at all: every box starts "stopped" and
   * `ensureRunning()` spawns it on the first HTTP request (boxholder
   * directive, 2026-07-04 -- the same lazy-per-worktree semantics
   * `workstreams-app/src/router/server/listener.ts` already has, now available to a production hub for
   * memory-constrained hosts). Never rejects -- a box that fails to come up
   * is reported via `getStatuses()`, not thrown.
   */
  async startAll(): Promise<void> {
    if (this.config.lazy) {
      for (const box of this.boxes.values()) box.status = "stopped";
      await this.hubState.load();
      await this.prestartLazy();
      return;
    }
    await Promise.all(Array.from(this.boxes.values()).map((box) => this.launch(box)));
  }

  /**
   * Lazy-mode boot pre-start, in two independent passes. Recency pass
   * (`keepRecent > 0`): pre-start the `keepRecent` most-recently-used
   * configured boxes (by persisted `hub-state.json` recency) so a hub restart
   * resumes the boxholder's working set rather than everything or nothing
   * (slugs no longer in the config are skipped; fewer recorded boxes means
   * fewer started). Schedule pass (always, even `keepRecent: 0`): pre-start any
   * box holding pending chat schedules so its in-process timers can't be
   * missed. Launches are awaited like a non-lazy `startAll` -- a failure is
   * reported via status, never thrown.
   */
  private async prestartLazy(): Promise<void> {
    // Recency pass (keepRecent > 0): resume the boxholder's working set by
    // pre-starting the top-`keepRecent` most-recently-used slugs.
    const ranked = this.hubState.slugsByRecency().filter((slug) => this.boxes.has(slug));
    const recent = this.config.keepRecent > 0 ? ranked.slice(0, this.config.keepRecent) : [];
    await Promise.all(recent.map((slug) => this.prestartBox(slug)));
    // Schedule pass (independent, applies even with keepRecent: 0): any
    // not-yet-running box whose chat-schedules.json holds an entry MUST come
    // up -- its timers live in the box's `bbx serve` process and a missed alarm
    // is unacceptable. Skips boxes the recency pass already started (no
    // double-start); an unresolvable path is warned-and-skipped inside
    // `boxHasPendingSchedules` (it would fail on demand anyway). `prestartBox`
    // arms the idle timer, and `evaluateIdle`'s per-cycle check then keeps the
    // box up until its last schedule fires and the file empties.
    for (const box of this.boxes.values()) {
      if (box.status === "running") continue;
      if (await boxHasPendingSchedules({ slug: box.slug, entryPath: box.entry.path })) await this.prestartBox(box.slug);
    }
  }

  /** Launch one pre-start box and, if it came up, seed its in-memory recency
   *  from the persisted value (so the keep-set ordering matches what the last
   *  hub incarnation saw) and arm its idle timer. */
  private async prestartBox(slug: string): Promise<void> {
    const box = this.boxes.get(slug);
    invariant(box, `prestart slug "${slug}" must be configured (filtered on boxes.has above)`);
    const persisted = this.hubState.lastActivity(slug);
    await this.launch(box);
    if (!this.get(slug)) return; // launch failed -- reported via status
    box.lastActivity = persisted ?? this.now();
    this.armIdleTimer(box);
  }

  /**
   * Lazy mode only: ensure `slug`'s box is running, spawning it on first
   * request and waiting for readiness if it's currently "stopped" --
   * mirrors `workstreams-app/src/router/server/listener.ts`'s `ensureRunning` for worktrees. Concurrent
   * callers for the same cold slug all await the one in-flight
   * `startPromise` rather than each spawning their own child. Returns the
   * endpoint once ready, or `undefined` if the slug isn't configured or the
   * launch failed (the caller -- `hub-server.ts` -- turns that into a 502).
   * Non-lazy hubs (or a slug already running) just resolve to `get(slug)`
   * with no spawn attempt -- `EndpointProvider.get()` alone is still
   * correct for them.
   */
  async ensureRunning(slug: string): Promise<Endpoint | undefined> {
    const box = this.boxes.get(slug);
    if (!box) return undefined;
    if (box.status === "running") {
      this.touch(box);
      return this.get(slug);
    }
    if (box.startPromise) {
      // Either our own cold-start below, or a crash-loop retry that raced
      // us in (markFailedOrScheduleRestart's own setTimeout doesn't set
      // startPromise -- only a slug actually requested does). Await it
      // rather than racing a second spawn for the same slug.
      await box.startPromise;
      return this.touchIfRunning(box);
    }
    // "unhealthy" (crash-loop budget exhausted -- needs SIGHUP, same as a
    // non-lazy hub) or "starting" via a scheduled backoff retry (no
    // in-flight promise to await) both fall through here: don't pile a
    // second spawn attempt on top, just report not-yet-available and let
    // the next request try again once that retry has had a chance to land.
    if (box.status !== "stopped") return this.get(slug);
    box.startPromise = this.launch(box).finally(() => {
      box.startPromise = undefined;
    });
    await box.startPromise;
    return this.touchIfRunning(box);
  }

  /** `get(box.slug)` also tells us, via a fresh read, whether the launch
   *  that just settled actually left the box running -- reading through
   *  `get()` (rather than re-checking `box.status` inline) sidesteps a
   *  TS control-flow-narrowing false positive across the `await` above
   *  (the compiler otherwise "remembers" an earlier `!== "running"` check
   *  on the same property access and refuses to narrow it back). */
  private touchIfRunning(box: ManagedBox): Endpoint | undefined {
    const endpoint = this.get(box.slug);
    if (endpoint) this.touch(box);
    return endpoint;
  }

  /** Record a request against a box: refresh its in-memory + persisted
   *  recency and (re)arm its idle timer. Lazy mode only -- a no-op otherwise,
   *  since resident boxes never idle-stop. */
  private touch(box: ManagedBox): void {
    if (!this.config.lazy) return;
    box.lastActivity = this.now();
    this.hubState.record(box.slug);
    this.armIdleTimer(box);
  }

  /** (Re)start a box's idle timer without touching recency -- the timer fires
   *  into `evaluateIdle`, which either stops the box or keeps it (keep-set)
   *  and re-arms. */
  private armIdleTimer(box: ManagedBox): void {
    if (box.idleTimer) clearTimeout(box.idleTimer);
    box.idleTimer = setTimeout(() => {
      void this.evaluateIdle(box.slug);
    }, this.config.idleMs);
    box.idleTimer.unref();
  }

  /**
   * The idle-timer's decision (`./lazy-idle.ts`), factored out of the timer
   * callback so tests can drive it deterministically. Returns which branch it took.
   */
  async evaluateIdle(slug: string): Promise<IdleOutcome> {
    const box = this.boxes.get(slug);
    if (!box) return "not-running";
    // prettier-ignore
    return evaluateLazyIdle(box, { keepSet: () => this.keepSetSlugs(), armIdleTimer: () => { this.armIdleTimer(box); }, stopBox: () => this.stopBox(box), askWork: () => this.workHold(slug) });
  }

  /** Ask a running box's child whether agent work is running. Injectable through `probeWorkHold`. */
  workHold(slug: string): Promise<ChildWorkAnswer> {
    const endpoint = this.get(slug);
    return endpoint ? this.probeWorkHold(endpoint, this.hubSecret) : Promise.resolve({ kind: "none", why: "not running" });
  }

  /** Every running box's answer, merged for the dev router (`GET /healthz/work`). */
  relayWorkHold(): Promise<WorkHold> {
    return relayWorkHold(Array.from(this.boxes.values()).filter((box) => box.status === "running").map((box) => ({ slug: box.slug, answer: this.workHold(box.slug) })));
  }

  /** The current keep-set (`./lazy-idle.ts`). Exposed for `evaluateIdle` and its tests. */
  keepSetSlugs(): string[] {
    return keepSetSlugs(this.boxes.values(), this.config.keepRecent);
  }

  /**
   * Lazy mode's idle-collection teardown: SIGTERM (SIGKILL fallback) the
   * box's child and park it back at "stopped" -- `ensureRunning()` will
   * cold-start it again on the next request, `getStatuses()`/`/healthz`
   * report "stopped" in the meantime, and the box picker still lists it
   * (it's driven by the static config, not live status -- see
   * `box-picker.ts`). Setting `status = "stopped"` BEFORE killing makes
   * `onChildExit`'s existing `if (box.status === "stopped") return;` guard
   * (written for `stopAll()`) treat this exit as expected too, so it's
   * reused rather than duplicated.
   */
  private async stopBox(box: ManagedBox): Promise<void> {
    if (box.idleTimer) clearTimeout(box.idleTimer);
    box.idleTimer = undefined;
    if (box.status !== "running") return;
    box.status = "stopped";
    const pid = box.child?.pid;
    box.child = undefined;
    box.port = undefined;
    killAfterGrace(pid);
  }

  /** SIGTERM every live child, SIGKILL any survivor after the grace
   *  period, same discipline as the dev router's teardown. */
  async stopAll(): Promise<void> {
    if (this.config.lazy) await this.hubState.flush();
    const boxes = Array.from(this.boxes.values());
    for (const box of boxes) {
      if (box.restartTimer) clearTimeout(box.restartTimer);
      if (box.idleTimer) clearTimeout(box.idleTimer);
      box.status = "stopped";
    }
    const pids = boxes.map((box) => box.child?.pid).filter((pid): pid is number => pid !== undefined);
    for (const pid of pids) killGroup(pid, "SIGTERM");
    if (pids.length === 0) return;
    // AWAITED, unlike the idle-collection path: the hub must not exit while a
    // box child is still finishing a git write. Once we exit, systemd's
    // cgroup teardown SIGKILLs whatever is left, and a git killed mid-index-write
    // leaves the box unable to commit at all.
    const survivors = await waitForExit(pids, BOX_KILL_GRACE_MS);
    for (const pid of survivors) {
      console.warn(`[hub] box child ${String(pid)}'s process group did not empty within the grace period; killing.`);
      killGroup(pid, "SIGKILL");
    }
  }

  /** SIGHUP handling: give any crash-looped ("unhealthy") box a fresh
   *  restart budget and try now instead of at its next slow retry. Does not
   *  re-read `hub.json` -- adding or removing boxes still requires a hub
   *  restart. */
  reloadUnhealthy(): void {
    for (const box of this.boxes.values()) {
      if (box.status !== "unhealthy") continue;
      box.consecutiveFailures = 0;
      box.lastError = undefined;
      void this.launch(box);
    }
  }

  get(slug: string): Endpoint | undefined {
    const box = this.boxes.get(slug);
    if (!box || box.status !== "running" || box.port === undefined) return undefined;
    return { slug, origin: `http://127.0.0.1:${box.port}` };
  }

  slugs(): string[] { return Array.from(this.boxes.keys()); }

  unavailable(slug: string): string | undefined {
    const box = this.boxes.get(slug);
    return !box || box.status === "running" ? undefined : box.lastError ?? `status ${box.status}`;
  }

  getStatuses(): BoxRuntimeStatus[] {
    return Array.from(this.boxes.values()).map(runtimeStatus);
  }

  private async launch(box: ManagedBox): Promise<void> {
    // Whatever launches now supersedes a pending retry, which would otherwise
    // spawn a second child for this slot.
    if (box.restartTimer) clearTimeout(box.restartTimer);
    box.restartTimer = undefined;
    box.status = "starting";
    const generation = ++box.generation;
    const launchStart = performance.now();
    try {
      const { child, port, boxRoot } = await spawnBoxChild({
        root: box.entry.path, slug: box.slug, hubSecret: this.hubSecret, spawn: this.spawnChild,
        ...(box.entry.secretsFile !== undefined && { secretsFile: box.entry.secretsFile }),
      });
      const spawnMs = Math.round(performance.now() - launchStart);
      // Swallow the execa promise rejection here (not just via .on("exit")) --
      // otherwise a killed child's eventual rejection surfaces minutes later
      // as an unhandledRejection and crashes the hub. Same fix router.ts
      // applies to its vite/fastify children.
      child.catch(() => { /* handled via onExit below */ });
      // stopAll() ran while this launch was spawning: it never saw this child.
      if (this.wasStopped(box)) { killAfterGrace(child.pid); return; }
      forwardChildOutput({ child, logFile: path.join(boxRoot, ".beebox", "hub-child.log") });

      box.child = child;
      box.port = port;

      installReloadHandler({ box, generation, launch: () => this.launch(box), isStopped: () => this.boxes.get(box.slug)?.status === "stopped", isReady: () => this.get(box.slug) !== undefined, retryLater: () => { this.scheduleLaunch(box, this.retryTiming.unhealthyMs); } });

      child.on("exit", (code, signal) => {
        this.onChildExit({ box, generation, code, signal });
      });

      await this.checkReady({ port, label: `box/${box.slug}` });
      if (box.generation !== generation || this.wasStopped(box)) return; // superseded, or stopAll() killed it mid-startup
      box.status = "running";
      box.consecutiveFailures = 0;
      box.lastError = undefined;
      box.lastStart = { at: new Date().toISOString(), spawnMs, readyMs: Math.round(performance.now() - launchStart) };
      // A lazy child can reach "running" through paths that never call
      // touch() -- a crash-loop backoff retry, or a keepRecent pre-start that
      // failed once and recovered. Without an idle timer such a box would sit
      // resident forever, outside both idle-stop and the keep-set. Arm it
      // here unconditionally; callers that do touch() just re-arm.
      if (this.config.lazy) this.armIdleTimer(box);
    } catch (e) {
      if (box.generation !== generation) return; // superseded mid-startup
      if (this.wasStopped(box)) { box.child = undefined; box.port = undefined; return; } // stopAll() killed it; schedule nothing
      const message = errorMessage(e);
      box.lastError = message;
      if (e instanceof BoxMaintenanceError) {
        box.status = "stopped";
        box.child = undefined;
        box.port = undefined;
        // Admission closure is not a crashing generation. A lazy hub starts
        // the box on its next request; a resident hub has no request to wait
        // for, so it retries when the closure expects to reopen.
        if (!this.config.lazy) this.scheduleLaunch(box, retryAfterClosure(e.retryAfterMs, this.retryTiming));
        return;
      }
      box.consecutiveFailures += 1;
      if (box.child) {
        // We're about to kill this generation's child ourselves (e.g. a
        // readiness timeout) -- mark the exit that kill will eventually
        // produce as "expected" so onChildExit doesn't ALSO treat it as an
        // unexpected crash and schedule a second, overlapping restart. Set
        // BEFORE killGroup() so there's no window for the exit event (which
        // can fire synchronously in tests, and fast in practice) to arrive
        // unguarded.
        box.expectedExitGeneration = generation;
        killAfterGrace(box.child.pid);
      }
      box.child = undefined;
      box.port = undefined;
      this.markFailedOrScheduleRestart(box);
    }
  }

  private onChildExit(params: {
    box: ManagedBox;
    generation: number;
    code: number | null;
    signal: NodeJS.Signals | null;
  }): void {
    const { box, generation, code, signal } = params;
    if (box.reloadPromise) return; // The surviving reload controller owns this exit.
    if (box.generation !== generation) return; // stale exit from a superseded generation
    if (box.status === "stopped") return; // expected -- stopAll() is tearing down
    if (box.expectedExitGeneration === generation) {
      // This generation's child was killed by launch()'s own
      // readiness-timeout catch block, which already recorded the failure
      // and scheduled the restart -- without this guard the same failure
      // gets double-counted and a second, overlapping child gets spawned.
      box.expectedExitGeneration = undefined;
      return;
    }

    box.lastError = `child exited unexpectedly (code=${String(code)}, signal=${String(signal)})`;
    box.consecutiveFailures += 1;
    box.child = undefined;
    box.port = undefined;
    this.markFailedOrScheduleRestart(box);
  }

  private markFailedOrScheduleRestart(box: ManagedBox): void {
    box.restarts += 1;
    const next = retryAfterFailure(box.consecutiveFailures, this.retryTiming);
    if (box.consecutiveFailures === MAX_CONSECUTIVE_FAILURES) console.warn(unhealthyWarning(box, this.retryTiming));
    box.status = next.unhealthy ? "unhealthy" : "starting";
    this.scheduleLaunch(box, next.delayMs);
  }

  private scheduleLaunch(box: ManagedBox, delayMs: number): void {
    if (box.restartTimer) clearTimeout(box.restartTimer);
    box.restartTimer = setTimeout(() => void this.launch(box), delayMs);
    box.restartTimer.unref();
  }

  /** A fresh read of `box.status`, so TS does not carry a narrowing across an `await`. */
  private wasStopped(box: ManagedBox): boolean {
    return box.status === "stopped";
  }
}
