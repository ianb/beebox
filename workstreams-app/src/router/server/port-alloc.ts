// Ports for the router's children, chosen outside the OS ephemeral range.
//
// `freePort` (beebox/src/lib/free-port.ts) binds port 0, so the OS picks from
// its ephemeral range: 49152–65535 on macOS (`sysctl net.inet.ip.portrange`),
// 32768–60999 on Linux. Every other process that binds port 0 draws from the
// same pool, and so does every outgoing connection's local port. Each observed
// theft of a worktree port was a port in that pool: a Lima forward, the Ollama
// app, and an unknown process at load 8.3 on 2026-11-30
// (issues/closed/bugs/2026-08-18-vite-port-walk-steals-the-hub-port.md).
//
// Below both ranges, only a process that asks for a fixed port can take one,
// and the probe here sees a fixed-port listener that is already up. A random
// pick also stops a worktree's two ports from being adjacent. The port is still
// free when returned, not reserved; `startWorktree` re-allocates if a child
// loses it anyway (core/port-collision.ts).

import { randomInt } from "node:crypto";
import net from "node:net";

/** Inclusive bounds, below the Linux (32768) and macOS (49152) ephemeral ranges. */
export const ROUTER_PORT_MIN = 20_000;
export const ROUTER_PORT_MAX = 32_767;

/** A port handed out stays off the table this long, so two starts in quick
 *  succession never get the same one before the first child has bound it. */
const RESERVE_MS = 60_000;
const MAX_CANDIDATES = 50;
const handedOut = new Map<number, number>();

export class NoRouterPortError extends Error {
  override name = "NoRouterPortError";
  constructor() {
    super(`No free port in ${String(ROUTER_PORT_MIN)}–${String(ROUTER_PORT_MAX)} after ${String(MAX_CANDIDATES)} candidates`);
  }
}

/** Whether `port` can be bound on `host` (undefined = the dual-stack default).
 *  Only "in use" means no; any other bind error (a sandbox's EPERM, say) is
 *  thrown, so it is reported as itself rather than as running out of ports. */
function bindable(port: number, host: string | undefined): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") resolve(false);
      else reject(err);
    });
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

/**
 * A port in [ROUTER_PORT_MIN, ROUTER_PORT_MAX] that binds on both 127.0.0.1
 * (where Vite and the hub listen) and the dual-stack default, and that this
 * process has not handed out in the last minute. `now` and `pick` are
 * injectable for tests.
 */
export async function freeRouterPort(options?: { now?: () => number; pick?: () => number }): Promise<number> {
  const now = options?.now ?? Date.now;
  const pick = options?.pick ?? ((): number => randomInt(ROUTER_PORT_MIN, ROUTER_PORT_MAX + 1));
  for (let i = 0; i < MAX_CANDIDATES; i++) {
    const port = pick();
    const at = now();
    for (const [held, since] of handedOut) if (at - since >= RESERVE_MS) handedOut.delete(held);
    if (handedOut.has(port)) continue;
    // Reserved before the awaits, so a parallel call cannot pick it meanwhile.
    handedOut.set(port, at);
    try {
      if ((await bindable(port, "127.0.0.1")) && (await bindable(port, undefined))) return port;
    } catch (err) {
      handedOut.delete(port);
      throw err;
    }
    handedOut.delete(port);
  }
  throw new NoRouterPortError();
}
