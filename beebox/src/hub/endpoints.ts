/**
 * Endpoints — the seam between supervision and routing (Track D's "Isolation
 * is layered" requirement, `plan:boxes-as-packages-v2`, verbatim:
 * "routing consumes *endpoints*, of which 'child process the hub spawned' is
 * merely the first implementation").
 *
 * An endpoint is nothing more than "where do I send HTTP/WS traffic for this
 * slug right now." `src/hub/supervisor/core.ts` is the only thing that knows HOW
 * an endpoint comes to exist (today: spawn a child process and wait for it
 * to answer `/healthz`; tomorrow: a chroot'd process, a VM, a socket). This
 * module and `src/hub/server/core.ts` must never import anything from
 * `supervisor.ts` — only this file's types.
 */

/** Where a box's traffic goes right now. */
import type { WorkHold } from "../lib/work-hold-contract.js";

export interface Endpoint {
  slug: string;
  /** e.g. `http://127.0.0.1:54213` — no trailing slash. With `socketPath`
   *  set, a placeholder (`http://localhost`) that names no port: the proxy
   *  and the readiness probe connect to the socket instead. */
  origin: string;
  /** The Unix socket a systemd-owned box listens on (`/run/beebox/<slug>.sock`). */
  socketPath?: string;
}

/**
 * The target http-proxy-3 connects to for an endpoint. Its `setupOutgoing`
 * copies `socketPath` from the target beside `host` and `port`, and its type
 * wants both of the latter, so a socket endpoint passes a placeholder pair
 * (verified against the pinned version, plan:per-box-units).
 */
export function proxyTarget(endpoint: Endpoint): string | { host: string; port: number; socketPath: string } {
  if (endpoint.socketPath === undefined) return endpoint.origin;
  return { host: "localhost", port: 0, socketPath: endpoint.socketPath };
}

/**
 * What the routing layer needs from whatever is producing endpoints. A
 * live view — `get` reflects the current state (a box may be mid-restart
 * and briefly absent), not a snapshot taken once at startup.
 */
export interface EndpointProvider {
  /** The current endpoint for `slug`, or `undefined` if the box isn't up
   *  (unconfigured slug, still starting, crash-looped and marked unhealthy). */
  get(slug: string): Endpoint | undefined;
  /** All slugs this provider knows about, whether or not they currently
   *  have a live endpoint — used for the `/` box listing and `/healthz`. */
  slugs(): string[];
  /**
   * Lazy-mode cold start (boxholder directive, 2026-07-04): for a provider
   * backing a lazy hub, spawn `slug`'s box if it's stopped and wait for it
   * to become ready, then return its endpoint — mirrors `workstreams-app/src/router/server/listener.ts`'s
   * `ensureRunning` for worktrees. A non-lazy provider may implement this as
   * a synchronous-under-the-hood `get(slug)` (see `Supervisor.ensureRunning`),
   * or omit it entirely — HTTP routing in `hub-server.ts` falls back to
   * plain `get()` when it's absent. Deliberately NOT consulted on the WS
   * upgrade path: an upgrade to a stopped box is refused (503), never used
   * to trigger a cold start (see `hub-server.ts`'s WS handler for why).
   */
  ensureRunning?(slug: string): Promise<Endpoint | undefined>;
  /**
   * Why a known slug has no endpoint right now (the last launch error, a
   * crash-loop latch), for the hub's 503 body. `undefined` for a running or
   * unknown slug, or when the provider records no reason.
   */
  unavailable?(slug: string): string | undefined;
  /**
   * Whether agent work is running in any live box, for the dev router's idle
   * stop (`GET /healthz/work`). Only the supervisor offers it: the lazy hub it
   * backs is a dev shape, and production's socket provider omits it.
   */
  relayWorkHold?(): Promise<WorkHold>;
}

/**
 * The single resolve path EVERY proxied HTTP route (the hub's catch-all and
 * the dedicated `/auth/google-services/callback` route) must use. A lazy
 * provider's `ensureRunning` already both cold-starts a stopped box AND
 * refreshes its idle timer when it's already running (`Supervisor.
 * ensureRunning`'s `touch()` call on the "running" branch) -- so routing
 * `get()`-then-`ensureRunning()`-on-miss (the pre-fix shape) only cold-starts
 * but never refreshes activity for a box that's already up, letting an
 * actively-used box's idle timer expire out from under live traffic. Always
 * preferring `ensureRunning` when the provider offers it fixes that with no
 * new provider surface; a provider without it (e.g. a test's
 * `staticEndpointProvider`) falls back to plain `get()`, unchanged from
 * before. WS upgrades deliberately do NOT go through this helper -- see the
 * "upgrade" handler in `server/core.ts` for why.
 */
export async function resolveEndpoint(slug: string, endpoints: EndpointProvider): Promise<Endpoint | undefined> {
  if (endpoints.ensureRunning) return endpoints.ensureRunning(slug);
  return endpoints.get(slug);
}

/**
 * A fixed-endpoint provider for tests: routing tests should never need a
 * real supervisor/child process, just a stand-in HTTP server's origin.
 */
export function staticEndpointProvider(endpoints: Endpoint[]): EndpointProvider {
  const bySlug = new Map(endpoints.map((endpoint) => [endpoint.slug, endpoint]));
  return {
    get: (slug) => bySlug.get(slug),
    slugs: () => Array.from(bySlug.keys()),
  };
}
