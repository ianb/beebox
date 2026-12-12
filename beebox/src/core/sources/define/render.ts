/**
 * `ctx.render`: read a page after its scripts ran, for a page that
 * `ctx.fetch` returns empty. The box's server does the read in its page
 * reader (`core/browser/reader.ts`): a browser apart from the box browser,
 * with no logins. Under `bbx source test` the answer comes from the fixture
 * case's recorded responses, like a fetch. See plan:web-data-sources (Track F).
 */

import { resolveAgentToken } from "../../agent/token.js";
import { READ_RESULT, type ReadResult } from "../../browser/reader.js";
import { errorMessage } from "../../../shared/error-guards.js";
import type { RunFailure } from "../result.js";
import type { Fetched, FetchOutcome, Transport } from "./fetch.js";

export interface RenderOptions {
  /** A CSS selector that must be on the page before it is read: the element the records come from. */
  waitFor?: string;
  /** Statuses returned to the recipe as they are, in place of a failure (for example 404). */
  accept?: number[];
}

/** Reads one page in the page reader. Throws when the reader could not be asked at all. */
export type Renderer = (url: string, opts: { waitFor?: string }) => Promise<ReadResult>;

type Unavailable = { kind: "no-server" } | { kind: "no-answer"; detail: string } | { kind: "refused"; status: number; body: string } | { kind: "reader"; detail: string };

function unavailableText(what: Unavailable): string {
  switch (what.kind) {
    case "no-server":
      return "the box's server is not running (BBX_SERVER_URL and BBX_BOX_NAME are not set)";
    case "no-answer":
      return `the box's server did not answer: ${what.detail}`;
    case "reader":
      return `the reader's browser failed before it reached the site: ${what.detail}`;
    case "refused":
      return `${what.body.slice(0, 500)} (HTTP ${String(what.status)})`;
  }
}

/** The reader could not do the read: no server, a refusal, or its browser failed. Not the site's fault. */
export class RenderUnavailableError extends Error {
  constructor(readonly what: Unavailable) {
    super(`ctx.render could not use the box's page reader: ${unavailableText(what)}`);
    this.name = "RenderUnavailableError";
  }
}

function fetched(page: { url: string; status: number; html: string }): Fetched {
  return {
    ok: true,
    status: page.status === 0 ? 200 : page.status,
    unchanged: false,
    text: page.html,
    bytes: new TextEncoder().encode(page.html),
    json: (): unknown => JSON.parse(page.html),
    headers: new Headers(),
    url: page.url,
  };
}

function statusFailure(status: number, host: string): RunFailure {
  const detail = `HTTP ${String(status)} from ${host}`;
  if (status === 429) return { kind: "rate-limited" };
  if (status === 404 || status === 410) return { kind: "gone", detail };
  if (status === 401 || status === 403) return { kind: "blocked", detail };
  if (status >= 500) return { kind: "unreachable", detail };
  return { kind: "changed", detail };
}

/** `ctx.render` over a renderer: the reader's answer as a fetch outcome. */
export function makeRender(renderer: Renderer): (url: string, opts?: RenderOptions) => Promise<FetchOutcome> {
  return async (url, opts) => {
    const host = new URL(url).host;
    const page = await renderer(url, opts?.waitFor === undefined ? {} : { waitFor: opts.waitFor });
    // The reader's own failure is not a fact about the site: no failure kind, so nobody is told the site is down.
    if (!page.ok && page.step === "reader") throw new RenderUnavailableError({ kind: "reader", detail: page.detail });
    if (!page.ok) {
      // The selector the recipe reads from is missing: the page changed. Anything else: the page did not load.
      return { ok: false, failure: page.step === "wait-for" ? { kind: "changed", detail: `${host}: ${page.detail}` } : { kind: "unreachable", detail: `${host}: ${page.detail}` } };
    }
    if (page.status >= 400 && opts?.accept?.includes(page.status) !== true) return { ok: false, failure: statusFailure(page.status, host) };
    return fetched(page);
  };
}

/** The renderer for a real run: the box's own server, as the box's agent. */
export const boxRenderer: Renderer = async (url, opts) => {
  const serverUrl = process.env["BBX_SERVER_URL"];
  const boxName = process.env["BBX_BOX_NAME"];
  if (serverUrl === undefined || serverUrl === "" || boxName === undefined || boxName === "") {
    throw new RenderUnavailableError({ kind: "no-server" });
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = resolveAgentToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${serverUrl.replace(/\/+$/, "")}/${boxName}/api/browser/read`, { method: "POST", headers, body: JSON.stringify({ url, ...opts }) });
  } catch (e) {
    throw new RenderUnavailableError({ kind: "no-answer", detail: errorMessage(e) });
  }
  const text = await response.text();
  if (response.status !== 200) throw new RenderUnavailableError({ kind: "refused", status: response.status, body: text });
  return READ_RESULT.parse(JSON.parse(text));
};

/** The renderer under `bbx source test`: the recorded response for the URL is the page after its scripts ran. */
export function fixtureRenderer(transport: Transport): Renderer {
  return async (url) => {
    let response: Response;
    try {
      response = await transport(url, { headers: {}, signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      return { ok: false, step: "open", detail: errorMessage(e) };
    }
    return { ok: true, url, status: response.status, html: await response.text() };
  };
}
