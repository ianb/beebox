/**
 * The hub's two diag-gated health routes, extracted from `hub-server.ts` to
 * keep `createHubServer` under its line cap.
 *
 * Both require the `BBX_DIAG_API_KEY` bearer token, mirroring the box server's
 * own `/healthz` (`src/webapp/server-root/root-routes.ts`). The hub's `/healthz` used to
 * be unauthenticated, publicly leaking slugs/PIDs/ports/error strings (nginx
 * proxies `/` straight to the hub), and reported a constant `status: "ok"`.
 *
 * - `GET /healthz` — the PASSIVE verdict from `getHealth()` (derived in
 *   `cli/commands/hub.ts` via `hubVerdict()`), served 503 when unhealthy so a
 *   monitor reading only the status code still alarms. No side effects.
 * - `GET /healthz/canary` — the ACTIVE check: cold-start one box and confirm
 *   it serves. The passive verdict only sees boxes the supervisor already
 *   tried to start; on a lazy hub most rest `stopped` and report nothing, so a
 *   fleet-wide startup break (e.g. a shared native-module ABI mismatch — the
 *   2026-07-16 incident) is invisible to it. The deploy can't drive a box
 *   through the normal proxy path — that's behind the session-cookie auth wall
 *   (`decideHubAuth`), and the diag key alone gets redirected to login — so
 *   this route drives `ensureRunning` server-side, THEN fetches the box's own
 *   `/healthz` (authenticated, requiring 200) so "canary ok" means the box
 *   answered its health endpoint, not merely that a socket accepted a
 *   connection — the supervisor's readiness probe (`waitForHttp`) treats ANY
 *   HTTP response as ready, so a child that listens but whose health handler
 *   is broken would otherwise pass. Deploy-only; not a monitor endpoint (it
 *   wakes a box). See `docs/server/health-checks.md`.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { verifyDiagBearerKey } from "../../webapp/auth.js";
import { errorMessage } from "../../shared/error-guards.js";
import type { Endpoint, EndpointProvider } from "../endpoints.js";
import { fetchEndpoint } from "../endpoint-fetch.js";
import { WORK_HOLD_PATH, verifyWorkProbeKey } from "../../lib/work-hold-contract.js";
import type { HubHealth } from "./core.js";
import type { DiskHealth } from "../disk-health.js";

/** Bound the canary's fetch of the box's own `/healthz` — a box that can't
 *  answer its health endpoint within this at deploy time is itself a fault. */
const CANARY_BOX_HEALTHZ_TIMEOUT_MS = 10_000;

/** 503 when the diag key isn't configured, 401 when it's missing/wrong; false
 *  means the reply was already sent and the handler must stop. */
function requireDiagKey(request: FastifyRequest, reply: FastifyReply): boolean {
  if (!process.env.BBX_DIAG_API_KEY) {
    void reply.status(503).send({ status: "unconfigured", error: "BBX_DIAG_API_KEY not set" });
    return false;
  }
  if (!verifyDiagBearerKey(request)) {
    void reply.status(401).send({ status: "unauthorized" });
    return false;
  }
  return true;
}

export function registerHealthRoutes(
  app: FastifyInstance,
  options: { endpoints: EndpointProvider; getHealth: () => HubHealth; getDiskHealth?: (() => DiskHealth) | undefined },
): void {
  const { endpoints, getHealth } = options;
  app.get("/healthz", async (request, reply) => {
    if (!requireDiagKey(request, reply)) return reply;
    const baseHealth = getHealth();
    if (options.getDiskHealth === undefined) {
      return reply.status(baseHealth.status === "unhealthy" ? 503 : 200).send(baseHealth);
    }
    const disk = options.getDiskHealth();
    const health = {
      ...baseHealth,
      status: baseHealth.status === "unhealthy" || disk.status === "low" ? "unhealthy" : "ok",
      disk,
    };
    return reply.status(health.status === "unhealthy" ? 503 : 200).send(health);
  });

  // The dev router asks this before it stops a worktree that looks idle by
  // HTTP (`webapp/server/work-hold.ts`). Gated on the router's own probe key,
  // which production never sets; registered only where the provider relays.
  const relayWorkHold = endpoints.relayWorkHold?.bind(endpoints);
  if (relayWorkHold !== undefined) {
    app.get(WORK_HOLD_PATH, async (request, reply) => {
      if (!verifyWorkProbeKey(request)) return reply.status(401).send({ status: "unauthorized" });
      return relayWorkHold();
    });
  }

  // `?box=` names the canary; unset picks the first configured slug. On a lazy
  // hub `ensureRunning` cold-starts and waits for readiness; on a non-lazy hub
  // it's `get()` under the hood and the box is already up. 200 if it reaches a
  // live endpoint, 503 (naming the slug) if it can't — the exact signal the
  // deploy needs when a child crash-loops.
  app.get<{ Querystring: { box?: string } }>("/healthz/canary", async (request, reply) => {
    if (!requireDiagKey(request, reply)) return reply;
    const slug = request.query.box ?? endpoints.slugs()[0];
    if (slug === undefined) return reply.status(503).send({ status: "no-boxes" });
    let endpoint: Endpoint | undefined;
    try {
      endpoint = (await endpoints.ensureRunning?.(slug)) ?? endpoints.get(slug);
    } catch (e) {
      return reply.status(503).send({ status: "canary-failed", slug, error: errorMessage(e) });
    }
    if (!endpoint) return reply.status(503).send({ status: "canary-failed", slug });
    // The endpoint exists (a socket accepts), but readiness accepts any HTTP
    // response — so confirm the box actually answers its own /healthz with a
    // 200. `requireDiagKey` above guarantees the key is set, so forward it.
    let boxStatus: number;
    try {
      const res = await fetchEndpoint(endpoint, {
        path: "/healthz",
        headers: { authorization: `Bearer ${process.env.BBX_DIAG_API_KEY ?? ""}` },
        timeoutMs: CANARY_BOX_HEALTHZ_TIMEOUT_MS,
      });
      boxStatus = res.status;
    } catch (e) {
      return reply.status(503).send({ status: "canary-failed", slug, error: errorMessage(e) });
    }
    if (boxStatus !== 200) {
      return reply.status(503).send({ status: "canary-failed", slug, boxHealthz: boxStatus });
    }
    return reply.status(200).send({ status: "ok", slug });
  });
}
