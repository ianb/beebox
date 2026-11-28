/**
 * Markdown export of one Google Docs tab.
 *
 * Drive's documented export (`files/<id>/export`) has no tab parameter and
 * runs every tab together. The Docs editor's own export URL takes one:
 * `docs.google.com/document/d/<id>/export?format=md&tab=<tabId>`. It is
 * undocumented, so every response is checked: it 307-redirects to a signed
 * `googleusercontent.com` URL that answers `text/x-markdown`, or a 429 HTML
 * page with no Retry-After when called faster than about one request in
 * ten seconds (measured 2026-11-26, plan:gdoc-tabs). Anything that is not a
 * 2xx Markdown body is an error, never content.
 */

import type { KyInstance } from "ky";
import { setTimeout as delay } from "node:timers/promises";

/** The tab export did not return Markdown. */
export class TabExportError extends Error {
  readonly status: number;
  readonly rateLimited: boolean;
  constructor(options: { tabId: string; status: number; contentType: string | null }) {
    super(
      `Exporting Google Docs tab ${options.tabId} returned HTTP ${String(options.status)} ` +
        `(${options.contentType ?? "no content type"}) instead of Markdown`,
    );
    this.name = "TabExportError";
    this.status = options.status;
    this.rateLimited = options.status === 429;
  }
}

/** Waits before each retry of a rate-limited export. */
const RETRY_WAITS_MS = [5_000, 10_000, 20_000];

/** Minimum gap between two exports from one service instance. */
const EXPORT_SPACING_MS = 2_000;

/**
 * Spaces calls so one sync's exports of a many-tab doc stay under the rate
 * limit: each call waits until `EXPORT_SPACING_MS` after the previous one.
 */
export function createExportPacer(): () => Promise<void> {
  let next = 0;
  return async () => {
    const now = Date.now();
    const wait = next - now;
    next = Math.max(now, next) + EXPORT_SPACING_MS;
    if (wait > 0) await delay(wait);
  };
}

/** Whether a response is the Markdown body of an export. Exported for tests. */
export function isMarkdownExport(response: { status: number; contentType: string | null }): boolean {
  if (response.status < 200 || response.status >= 300) return false;
  const type = response.contentType?.split(";")[0]?.trim().toLowerCase();
  return type === "text/x-markdown" || type === "text/markdown";
}

/**
 * Export one tab. `editorApi` is an authed ky instance with prefix
 * `https://docs.google.com/document/d`, retries off and HTTP errors not
 * thrown, so this function sees every status itself.
 */
export async function exportDocTab(
  editorApi: KyInstance,
  opts: { fileId: string; tabId: string; pace: () => Promise<void> },
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    await opts.pace();
    const response = await editorApi.get(`${encodeURIComponent(opts.fileId)}/export`, {
      searchParams: { format: "md", tab: opts.tabId },
    });
    const contentType = response.headers.get("content-type");
    if (isMarkdownExport({ status: response.status, contentType })) return response.text();
    // Drain the error page so the connection is released.
    await response.text();
    const wait = RETRY_WAITS_MS[attempt];
    if (response.status !== 429 || wait === undefined) {
      throw new TabExportError({ tabId: opts.tabId, status: response.status, contentType });
    }
    await delay(wait);
  }
}
