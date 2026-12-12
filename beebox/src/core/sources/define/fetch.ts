/**
 * `ctx.fetch`: a GET that classifies the common failures into run failure
 * kinds, waits between requests to one host, and can make a conditional
 * request. It does not guess `auth-required`: a recipe that sees a login page
 * says so itself. See plan:web-data-sources (Track C).
 */

import { errorMessage } from "../../../shared/error-guards.js";
import type { HttpCache } from "../recipe.js";
import type { RunFailure } from "../result.js";

/** The transport: `globalThis.fetch`, or recorded responses under `bbx source test`. */
export type Transport = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

export interface FetchOptions {
  headers?: Record<string, string>;
  /** Send the validators remembered for this URL; a 304 answers `unchanged: true`. */
  conditional?: boolean;
  /** Statuses returned to the recipe as they are, in place of a failure (for example 401 or 404). */
  accept?: number[];
}

export interface Fetched {
  ok: true;
  status: number;
  /** A 304 to a conditional request: the body was not sent. */
  unchanged: boolean;
  text: string;
  /** The body as bytes, for a file the recipe keeps with `ctx.saveFile` (an image, a PDF). */
  bytes: Uint8Array;
  /** The text parsed as JSON. Throws on text that is not JSON. */
  json(): unknown;
  headers: Headers;
  /** The URL after redirects. */
  url: string;
}

export type FetchOutcome = Fetched | { ok: false; failure: RunFailure };

const TIMEOUT_MS = 30_000;
/** The least time between two requests to one host. */
const HOST_DELAY_MS = 500;
/**
 * What `ctx.fetch` says it is, unless the recipe sends its own `user-agent`:
 * an ordinary desktop browser. Many sites refuse a request that names no
 * browser, or answer it with a different page.
 */
export const DEFAULT_USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

function statusFailure(response: Response, url: string): RunFailure {
  const detail = `HTTP ${response.status} from ${new URL(url).host}`;
  if (response.status === 429) {
    const retryAfter = response.headers.get("retry-after");
    return retryAfter === null ? { kind: "rate-limited" } : { kind: "rate-limited", retryAfter };
  }
  if (response.status === 404 || response.status === 410) return { kind: "gone", detail };
  if (response.status === 401 || response.status === 403) return { kind: "blocked", detail };
  if (response.status >= 500) return { kind: "unreachable", detail };
  return { kind: "changed", detail };
}

export interface Fetcher {
  fetch(url: string, opts?: FetchOptions): Promise<FetchOutcome>;
  /** The validators to remember for the next run. */
  http: HttpCache;
}

export function makeFetcher({ transport, http }: { transport: Transport; http: HttpCache }): Fetcher {
  const next: HttpCache = { ...http };
  const lastByHost = new Map<string, number>();

  async function pace(host: string): Promise<void> {
    const last = lastByHost.get(host);
    const wait = last === undefined || LOOPBACK.has(host) ? 0 : last + HOST_DELAY_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastByHost.set(host, Date.now());
  }

  async function fetchOne(url: string, opts?: FetchOptions): Promise<FetchOutcome> {
    const headers: Record<string, string> = { ...opts?.headers };
    if (!Object.keys(headers).some((name) => name.toLowerCase() === "user-agent")) headers["user-agent"] = DEFAULT_USER_AGENT;
    const remembered = opts?.conditional === true ? http[url] : undefined;
    if (remembered?.etag !== undefined) headers["if-none-match"] = remembered.etag;
    if (remembered?.lastModified !== undefined) headers["if-modified-since"] = remembered.lastModified;
    await pace(new URL(url).host);
    let response: Response;
    try {
      response = await transport(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e) {
      return { ok: false, failure: { kind: "unreachable", detail: `${new URL(url).host}: ${errorMessage(e)}` } };
    }
    if (response.status === 304) {
      return { ok: true, status: 304, unchanged: true, text: "", bytes: new Uint8Array(), json: () => null, headers: response.headers, url };
    }
    if (!response.ok && opts?.accept?.includes(response.status) !== true) return { ok: false, failure: statusFailure(response, url) };
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    if (opts?.conditional === true) {
      const etag = response.headers.get("etag") ?? undefined;
      const lastModified = response.headers.get("last-modified") ?? undefined;
      if (etag !== undefined || lastModified !== undefined) next[url] = { etag, lastModified };
    }
    return { ok: true, status: response.status, unchanged: false, text, bytes, json: (): unknown => JSON.parse(text), headers: response.headers, url: response.url === "" ? url : response.url };
  }

  return { fetch: fetchOne, http: next };
}

export const networkTransport: Transport = (url, init) => globalThis.fetch(url, { headers: init.headers, signal: init.signal, redirect: "follow" });
