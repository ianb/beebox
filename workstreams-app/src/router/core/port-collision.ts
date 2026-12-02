// A startup attempt that lost one of its ports to another process.
//
// The router probes a free port, then hands it to a child that binds it a
// moment later. Anything that binds in between wins, and the child exits:
// Vite with `Port <p> is already in use` (it runs with --strictPort), the hub
// with `listen EADDRINUSE: … :<p>`. That says nothing about the worktree, so
// `startWorktree` abandons the attempt and starts another with fresh ports
// instead of parking it `failed` (issues/closed/bugs/2026-08-18-vite-port-walk-steals-the-hub-port.md:
// `main` sat failed for 13 hours on 2026-11-30 from one such collision).

import type { PidExpectation } from "../pidfile.js";
import type { SpawnedChild } from "../effects.js";
import { ChildExitError, type ChildExit, type Generation } from "./generation.js";
import { killChildren, type CoreState } from "./worktree-teardown.js";
import type { StartPlan } from "./worktree-start.js";

/** Fresh-port attempts after the first, per `startWorktree` call. Bounded: a
 *  port that keeps colliding is something to look at, and parks as before. */
export const PORT_COLLISION_RETRIES = 2;

/** How long to wait for an exited child's output to drain before reading it.
 *  Node emits `exit` before the child's stdio closes, so the bind error can
 *  still be in flight when the exit listener runs. */
const OUTPUT_DRAIN_MS = 2_000;

/** Vite with --strictPort, and Node's `listen` (the hub), when a port is taken. */
const PORT_TAKEN_PATTERNS = [/Port (\d+) is already in use/gu, /EADDRINUSE[^\n]*:(\d+)(?!\d)/gu];

/**
 * The port a dead child failed to bind, or `null` when its exit was something
 * else. Matches only the exiting child's OWN port, so an EADDRINUSE from one of
 * the hub's box children (a different port) does not count.
 */
export function isPortCollision(args: {
  exit: ChildExit;
  ports: { frontendPort: number; backendPort: number };
  output: string;
}): number | null {
  const { exit, ports, output } = args;
  const port = exit.label === "vite" ? ports.frontendPort : ports.backendPort;
  const named = PORT_TAKEN_PATTERNS.flatMap((re) => [...output.matchAll(re)].map((m) => Number(m[1])));
  return named.includes(port) ? port : null;
}

/** Resolves once `child` has settled (its stdio closed) or after `ms`. */
function drained(state: CoreState, { child, ms }: { child: SpawnedChild; ms: number }): Promise<void> {
  const { effects } = state;
  return new Promise((resolve) => {
    const timer = effects.setTimer(ms, resolve);
    const done = (): void => {
      effects.clearTimer(timer);
      resolve();
    };
    child.then(done, done);
  });
}

/** The port this failed attempt lost, or `null` when it failed for another reason. */
export async function collidedPort(
  state: CoreState,
  args: { plan: StartPlan; generation: Generation; err: unknown },
): Promise<number | null> {
  const { plan, generation, err } = args;
  if (!(err instanceof ChildExitError)) return null;
  const isVite = err.exit.label === "vite";
  await drained(state, { child: isVite ? generation.vite : generation.fastify, ms: OUTPUT_DRAIN_MS });
  const output = (isVite ? generation.viteOutput : generation.fastifyOutput).read();
  return isPortCollision({ exit: err.exit, ports: plan, output });
}

/**
 * Drop a startup attempt that lost a port: stop listening to its children,
 * kill them, and remove its pidfile. The handle stays `starting`; the caller
 * starts the next attempt on it. The escalation timer is fire-and-forget, as
 * at the failed-start terminal.
 */
export async function abandonAttempt(
  state: CoreState,
  args: { name: string; plan: StartPlan; generation: Generation; port: number; attempt: number },
): Promise<void> {
  const { effects, log } = state;
  const { name, plan, generation, port, attempt } = args;
  const { vite, fastify } = generation;
  const expect: PidExpectation = { vitePid: vite.pid, fastifyPid: fastify.pid };
  const line = `port ${String(port)} was taken during startup; re-allocating (attempt ${String(attempt)}/${String(PORT_COLLISION_RETRIES)})`;
  log(`[${name}] ${line} (load1 ${effects.load1().toFixed(1)})`);
  if (!plan.logStream.writableEnded) plan.logStream.write(`=== ${line} ===\n`);
  generation.retire();
  killChildren(state, { vitePid: vite.pid, fastifyPid: fastify.pid });
  await effects.pidStore.remove(name, expect);
}
