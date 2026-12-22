/**
 * One request to an endpoint, whichever way it is reached: a TCP origin or a
 * Unix socket. `fetch` has no socket form, and the hub asks a box small
 * things in a few places (the readiness probe, the canary's `/healthz`, an
 * access grant), so all of them go through here.
 */

import http from "node:http";
import type { Endpoint } from "./endpoints.js";

export interface EndpointResponse {
  status: number;
  body: string;
}

/**
 * `timeoutMs` bounds socket inactivity only: a box that trickles its body can
 * outlast it. `deadlineMs` bounds the whole exchange, body included, for a
 * caller that must answer someone else in time (the work-hold relay).
 */
export function fetchEndpoint(
  endpoint: Endpoint,
  request: { path: string; method?: "GET" | "POST"; headers?: Record<string, string>; body?: string; timeoutMs: number; deadlineMs?: number },
): Promise<EndpointResponse> {
  const target: http.RequestOptions = endpoint.socketPath === undefined
    ? { ...hostPort(endpoint.origin) }
    : { socketPath: endpoint.socketPath };
  return new Promise((resolve, reject) => {
    const deadline = request.deadlineMs === undefined
      ? undefined
      : setTimeout(() => { req.destroy(new EndpointTimeoutError(endpoint.slug, request.deadlineMs ?? 0)); }, request.deadlineMs);
    const fail = (error: Error): void => { clearTimeout(deadline); reject(error); };
    const req = http.request(
      { ...target, path: request.path, method: request.method ?? "GET", timeout: request.timeoutMs, headers: request.headers },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => { body += chunk; });
        // A reply cut off mid-body ends neither way on its own; settle it here.
        res.on("aborted", () => { fail(new EndpointReplyCutError(endpoint.slug)); });
        res.on("error", fail);
        res.on("end", () => { clearTimeout(deadline); resolve({ status: res.statusCode ?? 0, body }); });
      },
    );
    req.on("error", fail);
    req.on("timeout", () => {
      req.destroy(new EndpointTimeoutError(endpoint.slug, request.timeoutMs));
    });
    req.end(request.body);
  });
}

function hostPort(origin: string): { host: string; port: number } {
  const url = new URL(origin);
  return { host: url.hostname, port: Number(url.port) };
}

class EndpointTimeoutError extends Error {
  constructor(slug: string, timeoutMs: number) {
    super(`box/${slug} did not answer within ${String(timeoutMs)} ms`);
    this.name = "EndpointTimeoutError";
  }
}

class EndpointReplyCutError extends Error {
  constructor(slug: string) {
    super(`box/${slug} closed its reply before the end`);
    this.name = "EndpointReplyCutError";
  }
}
