// Spawning one generation's two children, and watching them for the rest of
// their lives.
//
// Split out of router-worktree-start.ts, which kept getting longer: that file is
// now the shape of a cold start (resolve, bring up, publish or park) and this one
// is the children themselves. Read bin/docs/router-protocol.md before changing
// either — invariant #3 (swallow the execa rejection at the spawn site, before
// any await) lives here and has a pointing comment at the code implementing it.

import type { WriteStream } from "node:fs";
import { boxEntryToArg, type ResolvedBoxEntry } from "../box-entry.js";
import type { WorktreeHandle } from "../lifecycle.js";
import { statusError, type ResolvedWorktree, type SpawnedChild } from "../effects.js";
import { onChildExit, testBoxSecretsFileFor, type CoreState } from "./worktree-teardown.js";
import type { StartPlan, StartProgress } from "./worktree-start.js";
import { resolveBackendEntryPath } from "./backend-entry.js";

/**
 * How long a generation may take to answer HTTP.
 *
 * Was a fixed 30s, which is what turned a CPU shortage into a three-hour outage
 * on 2026-09-15: a cold Vite on a machine running two parallel test suites could
 * not compile and answer `GET /main/` in time, and the worktree parked as
 * permanently failed. `beebox/.taprc` records the scale of the distortion —
 * hub-e2e at 8.4s solo against 110.8s loaded — and the ledger puts p90 per-file
 * inflation at 3.05x under two concurrent full runs.
 *
 * A bigger number alone would be the wrong fix, and this one is only affordable
 * because of `childDeath` below: the budget is no longer what catches a broken
 * worktree (a dying child is, in about two seconds — FASTER than the old 30s),
 * only the backstop for a child that is alive but will never serve.
 */
export const READY_BUDGET_MS = 180_000;

/** A lifecycle child that exited before its generation reached `ready`. */
export interface ChildExit {
  label: string;
  code: number | null;
  signal: NodeJS.Signals | null;
}

export class ChildExitError extends Error {
  constructor(readonly exit: ChildExit) {
    super(`${exit.label} exited during startup (code=${String(exit.code)} signal=${String(exit.signal)})`);
    this.name = "ChildExitError";
  }
}

/** The two spawned children plus the tails of their output. */
export interface Generation {
  vite: SpawnedChild;
  fastify: SpawnedChild;
  viteOutput: { read: () => string };
  fastifyOutput: { read: () => string };
  /** Rejects as soon as either child exits while the generation is still
   *  `starting`; never resolves on its own. Raced against readiness so a child
   *  that dies fails the start immediately instead of waiting out the budget. */
  childDeath: Promise<never>;
  /** Abandon this generation: its children's later exits are ignored. Called by
   *  `startWorktree` before it kills a startup attempt that lost a port and
   *  starts another on the same handle — without it, the killed sibling's exit
   *  would reach `onChildExit` (keyed by handle, not pid) after the replacement
   *  reached `ready`, and tear the replacement down. */
  retire: () => void;
}

/**
 * Tee a child's stdout+stderr into the worktree log AND a fixed-size ring
 * buffer holding the tail of the interleaved output, which the failed-startup
 * page surfaces. The ring is byte-counted.
 */
function captureOutput(child: SpawnedChild, logStream: WriteStream): { read: () => string } {
  const maxBytes = 8 * 1024;
  let buf = "";
  const write = (s: string): void => {
    buf += s;
    if (buf.length > maxBytes) buf = buf.slice(buf.length - maxBytes);
  };
  child.stdout?.pipe(logStream, { end: false });
  child.stderr?.pipe(logStream, { end: false });
  child.stdout?.on("data", (d: Buffer) => write(d.toString("utf8")));
  child.stderr?.on("data", (d: Buffer) => write(d.toString("utf8")));
  return { read: () => buf };
}

/**
 * Resolve the boxes one generation serves. Each of wt.boxes may be a legacy box
 * dir, a v2 package root, or a v2 content dir (see box-entry.ts); resolve to
 * {contentDir, slug} before handing off to the backend, which no longer guesses
 * the slug itself.
 *
 * A test box (`TEST_BOXES=`) gets its own secret store so it never shares
 * entries with the boxholder's real boxes. Only the hub can give one box a
 * different store from its siblings, so the no-hub mode refuses instead. A test
 * entry that names no served box also refuses: the boxholder meant that box to
 * be isolated, and serving the list without it would hide the mistake.
 *
 * Runs before anything is spawned; `startWorktree` routes a throw from here to
 * the same parked `failed` record as a spawn failure.
 */
export async function resolveGenerationBoxes(state: CoreState, wt: ResolvedWorktree): Promise<ResolvedBoxEntry[]> {
  const { effects, config } = state;
  const name = wt.name;
  const testBoxes = await effects.resolveBoxEntries(wt.testBoxes);
  if (config.devNoHub && testBoxes.length > 0) {
    throw statusError(`${name}: TEST_BOXES needs the hub, which gives each test box its own secret store; the no-hub mode would put it on the real store`, 500);
  }
  const boxes = await effects.resolveBoxEntries(wt.boxes);
  const servedDirs = new Set(boxes.map((b) => b.contentDir));
  // resolveBoxEntries keeps input order, so index i is the entry as written.
  const unserved = testBoxes.flatMap((b, i) => (servedDirs.has(b.contentDir) ? [] : [wt.testBoxes[i] ?? b.contentDir]));
  if (unserved.length > 0) {
    throw statusError(`${name}: TEST_BOXES lists ${unserved.map((e) => JSON.stringify(e)).join(", ")}, which BOXES does not serve`, 500);
  }
  const testDirs = new Set(testBoxes.map((b) => b.contentDir));
  return boxes.map((b) =>
    testDirs.has(b.contentDir) ? { ...b, secretsFile: testBoxSecretsFileFor(config.browseDir, { worktree: name, slug: b.slug }) } : b,
  );
}

/**
 * Throw when `handle` is no longer the map's generation for its name: a stop,
 * and maybe a replacement start, landed during one of this start's awaits.
 * Checked at each step that writes per-name shared state (the hub config, the
 * spawn, the pidfile), so a superseded start never overwrites its
 * replacement's. The terminals' own guards (invariant #5) then clean up.
 */
export function assertCurrent(state: CoreState, handle: WorktreeHandle): void {
  if (state.worktrees.get(handle.name) !== handle) throw statusError(`${handle.name}: start superseded`, 502);
}

export async function spawnGeneration(
  state: CoreState,
  {
    plan,
    handle,
    progress,
    resolvedBoxes,
  }: { plan: StartPlan; handle: WorktreeHandle; progress: StartProgress; resolvedBoxes: ResolvedBoxEntry[] },
): Promise<Generation> {
  const { effects, config } = state;
  const { wt, backendPort, childEnv, logStream } = plan;
  const name = wt.name;

  // Resolved once per generation spawn (not inside the readiness-poll loop
  // below), so a fallback to a pre-rename path warns exactly once per spawn
  // attempt. See core/backend-entry.ts.
  const warnStalePath = (msg: string): void => console.warn(msg);
  const resolveEntry = (key: "hubEntry" | "noHubEntry" | "tsxPreload"): Promise<string> =>
    resolveBackendEntryPath({ pathExists: effects.pathExists, warn: warnStalePath, checkoutBackendCwd: wt.backendCwd, key });
  const entry = await resolveEntry(config.devNoHub ? "noHubEntry" : "hubEntry");
  const tsxPreload = await resolveEntry("tsxPreload");
  // The hub config is one file per worktree name, shared with any replacement.
  assertCurrent(state, handle);
  const backendArgs = config.devNoHub
    ? [entry, ...resolvedBoxes.map(boxEntryToArg)]
    : [entry, "engine", "hub", "--config", await effects.writeHubConfig({ name, backendPort, resolvedBoxes })];
  assertCurrent(state, handle);
  const fastify = effects.spawn("node", {
    args: [`--import=${tsxPreload}`, "--import", "tsx", ...backendArgs],
    options: {
      cwd: wt.backendCwd,
      // The probe key goes to the backend only: it answers the router's
      // work-hold question (core/idle-stop.ts). Vite has no use for it.
      env: { ...childEnv, BBX_WORK_PROBE_KEY: config.workProbeKey },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
      cleanup: true,
      extendEnv: false,
    },
  });
  // Invariant #3 of bin/docs/router-protocol.md: swallow the execa rejection at
  // spawn time — the VERY NEXT line, before any await. Without it the rejection
  // becomes an unhandledRejection minutes later (when the killed child finally
  // exits) and crashes the whole router. Actual exit handling happens via
  // .on("exit") below; this only prevents the crash. Was a real bug until
  // 2026-06-04. The waitForHttp-failure path throws between here and the exit
  // wiring, so this MUST be here, not on the success path.
  fastify.catch(() => {
    /* handled via .on("exit") + failed-state UX */
  });
  const fastifyOutput = captureOutput(fastify, logStream);
  try {
    return spawnFrontend({ state, plan, handle, progress, name, fastify, fastifyOutput });
  } catch (err) {
    // Fastify is already running; a throw before its exit listener is wired
    // would leave it ownerless once failBeforeSpawn parks the record.
    effects.killGroup(fastify.pid);
    throw err;
  }
}

function spawnFrontend({ state, plan, handle, progress, name, fastify, fastifyOutput }: {
  state: CoreState; plan: StartPlan; handle: WorktreeHandle; progress: StartProgress; name: string;
  fastify: SpawnedChild; fastifyOutput: Generation["fastifyOutput"];
}): Generation {
  const { effects, log } = state;
  const { wt, frontendPort, childEnv, logStream } = plan;

  // The frontend's own Vite (`wt.viteBin`), not the workspace root's hoisted
  // `node_modules/.bin/vite`: the root one is whatever major another package
  // pulled in (Vite 8 via wxt on 2026-09-25, against a config and plugin-react
  // written for Vite 5), so dev and `pnpm build` ran different bundlers.
  // `--strictPort` because Vite's default is to walk to the NEXT port when the
  // requested one is taken, which was often the hub's: the hub then died with
  // EADDRINUSE and the cause sat 30 lines up the log (`main`, 2026-08-18).
  // Failing loudly names the right child and the right port, which is what
  // lets `startWorktree` recognize a port collision and re-allocate.
  const vite = effects.spawn(wt.viteBin, {
    args: ["dev", "--port", String(frontendPort), "--strictPort"],
    options: {
      cwd: wt.frontendCwd,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
      cleanup: true,
      extendEnv: false,
    },
  });
  vite.catch(() => {
    /* see fastify.catch above — same reason (invariant #3) */
  });
  const viteOutput = captureOutput(vite, logStream);

  // ONE exit listener per child, attached here and never removed, dispatching
  // on the handle's current phase.
  //
  // It used to be attached in `publishGeneration` instead — i.e. only after
  // readiness — which left the whole of startup watched by nothing but a
  // stopwatch, unable to tell a slow Vite from a dead one. Attaching a startup
  // listener and detaching it at the terminal would be worse, not better: it
  // opens a window between the readiness probe resolving and publication in
  // which a dying child has no listener at all, and `SpawnedChild`
  // (router-effects.ts) exposes no detach to close it with. So the listener
  // outlives every phase and asks the handle what to do.
  let failReadiness: (err: unknown) => void = () => {
    /* replaced synchronously below, before any child can exit */
  };
  const childDeath = new Promise<never>((_resolve, reject) => {
    failReadiness = reject;
  });
  // This promise is only ever rejected, and the race that consumes it may settle
  // first — without this, a child dying after a successful start is an
  // unhandledRejection that takes the router down. Same discipline as invariant
  // #3's spawn-site catches above.
  childDeath.catch(() => {
    /* consumed by the readiness race, or deliberately dropped after it */
  });

  let retired = false;
  const watch = (child: SpawnedChild, label: string): void => {
    child.on("exit", (code, signal) => {
      log(`[${name}] ${label} exited code=${code} signal=${signal}`);
      if (retired) {
        log(`[${name}] ${label} exit from a retired startup attempt, ignoring`);
        return;
      }
      if (handle.lifecycle.phase === "starting") {
        progress.failurePhase = "childExit";
        failReadiness(new ChildExitError({ label, code, signal }));
        return;
      }
      // `ready` tears the generation down; `failed` and `stopping` are already
      // terminal and onChildExit no-ops on both (its `if (!ready) return`),
      // which is what makes one listener safe across the whole lifecycle.
      onChildExit(state, handle);
    });
  };
  watch(vite, "vite");
  watch(fastify, "fastify");

  // The log stream belongs to this generation's children, which pipe into it
  // with `end: false`. An execa promise settles once its process has exited AND
  // its stdio has closed, so ending after both settle writes nothing after the
  // last piped byte. Every teardown (stop, idle, child death, failed start,
  // superseded publication) ends in both children exiting, so this one place
  // closes the handle for all of them (issues: router log stream never ends).
  void Promise.allSettled([vite, fastify]).then(() => {
    if (!logStream.writableEnded) logStream.end(`=== generation ended ${new Date(effects.now()).toISOString()} ===\n`);
  });

  return {
    vite,
    fastify,
    viteOutput,
    fastifyOutput,
    childDeath,
    retire: () => {
      retired = true;
    },
  };
}
