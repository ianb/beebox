/**
 * The page reader: a second browser that opens one public page, lets its
 * scripts run, and returns the page's HTML (plan:web-data-sources, Track F).
 *
 * It is for scheduled reads (`ctx.render` in a source recipe). It is not the
 * box browser: it has its own session, socket directory and profile
 * (`paths.readerSocketDir`, `paths.readerProfile`), so it never holds the
 * person's logins or this box's pass, the dashboard does not list it, and a
 * read cannot move or read the person's tab. The host runs one read at a
 * time and closes the reader's browser after each one.
 *
 * One read is four agent-browser commands: `open`, `wait --load networkidle`
 * (a page that never goes idle is still read), an optional wait for a selector,
 * and one `eval` that returns the URL, the HTTP status and the HTML together.
 */

import * as path from "node:path";
import { z } from "zod";
import { TIMED_OUT_EXIT_CODE, type ExecReply } from "./command-socket.js";
import { READER_SESSION, type BrowserPaths } from "./paths.js";

/** What a read asks for. */
export const READ_REQUEST = z.strictObject({
  url: z.url({ protocol: /^https?$/ }).max(8192),
  /** A CSS selector that must be on the page before it is read. */
  // Not a flag: agent-browser reads `--profile=...` anywhere in its arguments, and that would leave the reader's profile.
  waitFor: z.string().min(1).max(1024).regex(/^[^-]/, "a CSS selector cannot start with -").regex(/\D/, "a CSS selector, not a number (agent-browser reads a number as a delay)").optional(),
});
export type ReadRequest = z.infer<typeof READ_REQUEST>;

/**
 * Which step of a read failed. `open`: the site did not load. `wait-for`: the
 * selector never appeared. `read`: the loaded page could not be returned.
 * `reader`: the reader's own browser failed; it says nothing about the site.
 */
const READ_FAILURE_STEPS = ["open", "wait-for", "read", "reader"] as const;

export const READ_RESULT = z.discriminatedUnion("ok", [
  z.strictObject({
    ok: z.literal(true),
    /** The URL after redirects and any navigation the page did itself. */
    url: z.string(),
    /** The HTTP status of the page's own request; 0 when the browser did not report one. */
    status: z.number().int(),
    html: z.string(),
  }),
  z.strictObject({ ok: z.literal(false), step: z.enum(READ_FAILURE_STEPS), detail: z.string() }),
]);
export type ReadResult = z.infer<typeof READ_RESULT>;

/**
 * The page as one JSON string. Scripts are left out, except the data blocks a
 * recipe reads: `application/ld+json` and `application/json` (for example a
 * framework's page data).
 */
const READ_SCRIPT = "(()=>{const c=document.documentElement.cloneNode(true);for(const e of c.querySelectorAll('script')){const t=(e.getAttribute('type')||'').toLowerCase();if(t!=='application/ld+json'&&t!=='application/json')e.remove()}const n=performance.getEntriesByType('navigation')[0];return JSON.stringify({url:location.href,status:(n&&n.responseStatus)||0,html:'<!DOCTYPE html>'+c.outerHTML})})()";

const PAGE = z.object({ url: z.string(), status: z.number().int(), html: z.string() });

const OPEN_TIMEOUT_MS = 45_000;
const IDLE_TIMEOUT_MS = 20_000;
const WAIT_FOR_TIMEOUT_MS = 20_000;
const EVAL_TIMEOUT_MS = 20_000;
const CLOSE_TIMEOUT_MS = 10_000;

/** Runs one agent-browser command in the reader's environment. */
export type ReaderRun = (args: readonly string[], opts: { timeoutMs: number; fullOutput?: boolean }) => Promise<ExecReply>;

/** The reader's environment: the box browser's, with its own session, sockets and profile. */
export function readerEnv(env: Record<string, string>, paths: BrowserPaths): Record<string, string> {
  return {
    ...env,
    AGENT_BROWSER_SOCKET_DIR: paths.readerSocketDir,
    AGENT_BROWSER_SESSION: READER_SESSION,
    AGENT_BROWSER_PROFILE: paths.readerProfile,
    // Not the box browser's downloads: a URL that serves a file must not leave it among the person's.
    AGENT_BROWSER_DOWNLOAD_PATH: path.join(paths.readerProfile, "downloads"),
    // The reader's daemon has nothing to keep between reads.
    AGENT_BROWSER_IDLE_TIMEOUT_MS: "60000",
  };
}

function said(reply: ExecReply): string {
  const text = `${reply.stderr}${reply.stdout}`.trim();
  return text === "" ? `exit code ${String(reply.exitCode)}` : text.slice(0, 500);
}

/** The page in `eval`'s output, or null for output that is cut off or not this shape. */
export function parseReaderPage(stdout: string): z.infer<typeof PAGE> | null {
  try {
    const outer: unknown = JSON.parse(stdout);
    if (typeof outer !== "string") return null;
    const page = PAGE.safeParse(JSON.parse(outer));
    return page.success ? page.data : null;
  } catch (_e) {
    return null;
  }
}

const LOOPBACK = /^(localhost|127(\.\d+){3}|\[::1])$/;

function isLoopback(url: string): boolean {
  try {
    return LOOPBACK.test(new URL(url).hostname);
  } catch (_e) {
    return false;
  }
}

/**
 * True when `open` failed because of the site: Chrome's own network error
 * (`net::ERR_NAME_NOT_RESOLVED`, `net::ERR_CONNECTION_REFUSED`) or a page
 * that did not load in time. Any other failure is the reader's: a browser
 * that did not start, a daemon that did not answer.
 */
function isSiteFailure(opened: ExecReply): boolean {
  return opened.exitCode === TIMED_OUT_EXIT_CODE || /\bnet::ERR_/.test(`${opened.stderr}${opened.stdout}`);
}

async function evalPage(run: ReaderRun): Promise<ReadResult> {
  const read = await run(["eval", READ_SCRIPT], { timeoutMs: EVAL_TIMEOUT_MS, fullOutput: true });
  // The page was open and the browser did not answer for it: the reader's failure, not the site's.
  if (read.exitCode !== 0) return { ok: false, step: "reader", detail: said(read) };
  const page = parseReaderPage(read.stdout);
  if (page === null) return { ok: false, step: "read", detail: "the page is over the 20 MB limit, or the browser's answer was not readable" };
  return { ok: true, ...page };
}

/**
 * True once the selector matches. Not `wait <selector>`, which waits for a
 * visible element: a recipe parses the HTML, so an item a page keeps hidden
 * (a calendar day not yet opened) counts.
 */
function presentScript(selector: string): string {
  return `document.querySelector(${JSON.stringify(selector)}) !== null`;
}

async function readOpenPage(run: ReaderRun, request: ReadRequest): Promise<ReadResult> {
  const opened = await run(["open", request.url], { timeoutMs: OPEN_TIMEOUT_MS });
  if (opened.exitCode !== 0) return { ok: false, step: isSiteFailure(opened) ? "open" : "reader", detail: said(opened) };
  // A page that polls never goes idle; it is read as it stands.
  await run(["wait", "--load", "networkidle"], { timeoutMs: IDLE_TIMEOUT_MS });
  let missing: ReadResult | null = null;
  if (request.waitFor !== undefined) {
    const waited = await run(["wait", "--fn", presentScript(request.waitFor)], { timeoutMs: WAIT_FOR_TIMEOUT_MS });
    if (waited.exitCode !== 0) {
      const why = waited.exitCode === TIMED_OUT_EXIT_CODE ? ` within ${String(WAIT_FOR_TIMEOUT_MS / 1000)} s` : `: ${said(waited)}`;
      missing = { ok: false, step: "wait-for", detail: `"${request.waitFor}" did not appear${why}` };
    }
  }
  const page = await evalPage(run);
  // A public page that sends the reader to this machine (the browser dashboard listens here) is not read.
  if (page.ok && isLoopback(page.url) && !isLoopback(request.url)) return { ok: false, step: "open", detail: `the page redirected to a local address (${page.url})` };
  // The browser failed after the page opened: that, not the selector, is what went wrong.
  if (missing === null || (!page.ok && page.step === "reader")) return page;
  // An error page has no item to wait for: its status says more than the missing selector does.
  return page.ok && page.status >= 400 ? page : missing;
}

/** Read one page, then close the reader's browser whatever happened. */
export async function readPage(run: ReaderRun, request: ReadRequest): Promise<ReadResult> {
  try {
    return await readOpenPage(run, request);
  } finally {
    await run(["close"], { timeoutMs: CLOSE_TIMEOUT_MS });
  }
}
