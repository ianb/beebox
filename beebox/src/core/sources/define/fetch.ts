/**
 * `ctx.fetch`: a GET that classifies the common failures into run failure
 * kinds, waits between requests to one host, and can make a conditional
 * request. It does not guess `auth-required`: a recipe that sees a login page
 * says so itself. On the network it tries a passing failure again, within a
 * time budget for the whole run. See plan:web-data-sources (Track C) and
 * plan:source-runs-and-readers (Track E).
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
/** The largest body read. A body over it is not a page a recipe can use, and is never held whole. */
const MAX_BODY_BYTES = 50 * 1024 * 1024;
/** Answers that often pass by themselves. 429 is not one: a site that asks us to slow down is `rate-limited`. */
const PASSING_STATUSES: ReadonlySet<number> = new Set([500, 502, 503, 504, 522, 524]);

/** How a fetch from the network is tried again. Absent under `bbx source test`, where an answer never changes. */
export interface RetryPolicy {
  /** The wait before each further attempt. */
  delaysMs: readonly number[];
  /** The time one run may spend on further attempts, their waits included. */
  budgetMs: number;
  sleep: (ms: number) => Promise<void>;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

export const NETWORK_RETRY: RetryPolicy = { delaysMs: [2000, 8000], budgetMs: 120_000, sleep };
/** The least time between two requests to one host. */
const HOST_DELAY_MS = 500;
/**
 * What `ctx.fetch` says it is, unless the recipe sends its own `user-agent`:
 * an ordinary desktop browser. Many sites refuse a request that names no
 * browser, or answer it with a different page.
 */
const DEFAULT_USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36";

const LOOPBACK: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A server on this machine is not somebody's site: no pause between requests or before another attempt. */
const isLoopback = (url: string): boolean => LOOPBACK.has(new URL(url).hostname);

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

/** The body, or null when it is over the limit. Reads as a stream, so a huge body is dropped and not held. */
async function readBody(response: Response): Promise<Uint8Array | null> {
  if (response.body === null) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

interface Attempt {
  outcome: FetchOutcome;
  /** The failure may pass by itself. */
  passing: boolean;
}

const failed = (failure: RunFailure, passing: boolean): Attempt => ({ outcome: { ok: false, failure }, passing });

export interface FetcherInput {
  transport: Transport;
  http: HttpCache;
  retry?: RetryPolicy | undefined;
}

export function makeFetcher({ transport, http, retry }: FetcherInput): Fetcher {
  const next: HttpCache = { ...http };
  const lastByHost = new Map<string, number>();
  let retryMsLeft = retry?.budgetMs ?? 0;

  async function pace(url: string): Promise<void> {
    // Recorded answers (no retry policy) reach no site.
    if (retry === undefined || isLoopback(url)) return;
    const { host } = new URL(url);
    const last = lastByHost.get(host);
    const wait = last === undefined ? 0 : last + HOST_DELAY_MS - Date.now();
    if (wait > 0) await retry.sleep(wait);
    lastByHost.set(host, Date.now());
  }

  async function attempt(url: string, { opts, headers, timeoutMs }: { opts: FetchOptions | undefined; headers: Record<string, string>; timeoutMs: number }): Promise<Attempt> {
    const { host } = new URL(url);
    await pace(url);
    try {
      const response = await transport(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (response.status === 304) {
        return { outcome: { ok: true, status: 304, unchanged: true, text: "", bytes: new Uint8Array(), json: () => null, headers: response.headers, url }, passing: false };
      }
      if (!response.ok && opts?.accept?.includes(response.status) !== true) return failed(statusFailure(response, url), PASSING_STATUSES.has(response.status));
      const bytes = await readBody(response);
      if (bytes === null) return failed({ kind: "changed", detail: `${host}: the answer is over the ${String(MAX_BODY_BYTES / 1024 / 1024)} MB limit` }, false);
      const text = new TextDecoder().decode(bytes);
      if (opts?.conditional === true) {
        const etag = response.headers.get("etag") ?? undefined;
        const lastModified = response.headers.get("last-modified") ?? undefined;
        if (etag !== undefined || lastModified !== undefined) next[url] = { etag, lastModified };
      }
      return { outcome: { ok: true, status: response.status, unchanged: false, text, bytes, json: (): unknown => JSON.parse(text), headers: response.headers, url: response.url === "" ? url : response.url }, passing: false };
    } catch (e) {
      // No answer, or one that broke off partway through its body.
      return failed({ kind: "unreachable", detail: `${host}: ${errorMessage(e)}` }, true);
    }
  }

  async function fetchOne(url: string, opts?: FetchOptions): Promise<FetchOutcome> {
    const headers: Record<string, string> = { ...opts?.headers };
    if (!Object.keys(headers).some((name) => name.toLowerCase() === "user-agent")) headers["user-agent"] = DEFAULT_USER_AGENT;
    const remembered = opts?.conditional === true ? http[url] : undefined;
    if (remembered?.etag !== undefined) headers["if-none-match"] = remembered.etag;
    if (remembered?.lastModified !== undefined) headers["if-modified-since"] = remembered.lastModified;
    let result = await attempt(url, { opts, headers, timeoutMs: TIMEOUT_MS });
    for (const pause of retry?.delaysMs ?? []) {
      const delay = isLoopback(url) ? 0 : pause;
      if (!result.passing || retry === undefined || retryMsLeft <= delay) break;
      const started = Date.now();
      await retry.sleep(delay);
      result = await attempt(url, { opts, headers, timeoutMs: Math.min(TIMEOUT_MS, retryMsLeft - delay) });
      retryMsLeft -= Math.max(delay, Date.now() - started);
    }
    return result.outcome;
  }

  return { fetch: fetchOne, http: next };
}

export const networkTransport: Transport = (url, init) => globalThis.fetch(url, { headers: init.headers, signal: init.signal, redirect: "follow" });
