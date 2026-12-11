/**
 * The fixture site a build eval serves on 127.0.0.1: the scenario's files,
 * its optional query-aware handler, a request log, and the mutations a step
 * applies (replace a file, go down, answer an error status, come back).
 */

import * as http from "node:http";
import type { AddressInfo } from "node:net";
import { assertNever } from "../../../shared/invariant.js";
import type { SiteAnswer, SiteFile, SiteMutation, SiteSpec } from "../scenario.js";

export interface LoggedRequest {
  at: string;
  method: string;
  url: string;
  /** The status answered, or "dropped" while the site is down. */
  outcome: number | "dropped";
}

type Mode = { kind: "up" } | { kind: "down" } | { kind: "status"; status: number };

export interface FixtureServer {
  base: string;
  port: number;
  requests: LoggedRequest[];
  /** Replace the whole site (files, handler) and bring it up. */
  reset: (spec: SiteSpec) => void;
  apply: (mutation: SiteMutation) => void;
  close: () => Promise<void>;
}

const NOT_FOUND: SiteAnswer = { status: 404, body: "not found\n", contentType: "text/plain" };

/** What the site answers for one request in its current state; null drops the connection. */
function answerFor(url: URL, { spec, files, mode }: { spec: SiteSpec; files: Record<string, SiteFile>; mode: Mode }): SiteAnswer | null {
  switch (mode.kind) {
    case "down":
      return null;
    case "status":
      return { status: mode.status, body: `{"error":"status ${mode.status}"}\n`, contentType: "application/json" };
    case "up": {
      const handled = spec.handle?.({ path: url.pathname, query: url.searchParams }, files) ?? null;
      if (handled !== null) return handled;
      const file = files[url.pathname];
      return file === undefined ? NOT_FOUND : { status: 200, ...file };
    }
    default:
      return assertNever(mode);
  }
}

class FixtureListenError extends Error {
  constructor(port: number, cause: unknown) {
    super(`fixture site could not listen on 127.0.0.1:${port}`, { cause });
    this.name = "FixtureListenError";
  }
}

/** Start the site on `port` (0 picks a free one). */
export async function startFixtureServer(spec: SiteSpec, { port }: { port: number }): Promise<FixtureServer> {
  let current = spec;
  let files: Record<string, SiteFile> = { ...spec.files };
  let mode: Mode = { kind: "up" };
  const requests: LoggedRequest[] = [];

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const answer = answerFor(url, { spec: current, files, mode });
    requests.push({ at: new Date().toISOString(), method: req.method ?? "GET", url: url.pathname + url.search, outcome: answer === null ? "dropped" : answer.status });
    if (answer === null) {
      req.socket.destroy();
      return;
    }
    res.writeHead(answer.status, { "content-type": answer.contentType });
    res.end(answer.body);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", (e) => reject(new FixtureListenError(port, e)));
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === "string") throw new FixtureListenError(port, address);

  return {
    base: `http://127.0.0.1:${address.port}`,
    port: address.port,
    requests,
    reset: (next) => {
      current = next;
      files = { ...next.files };
      mode = { kind: "up" };
    },
    apply: (mutation) => {
      switch (mutation.kind) {
        case "set-file":
          files[mutation.path] = mutation.file;
          return;
        case "remove-file":
          files = Object.fromEntries(Object.entries(files).filter(([path]) => path !== mutation.path));
          return;
        case "down":
          mode = { kind: "down" };
          return;
        case "status":
          mode = { kind: "status", status: mutation.status };
          return;
        case "up":
          mode = { kind: "up" };
          return;
        default:
          assertNever(mutation);
      }
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
