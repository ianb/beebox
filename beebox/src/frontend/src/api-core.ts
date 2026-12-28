/**
 * Core API client primitives shared across the api.ts surface and its
 * siblings: URL/base construction. Kept separate so api.ts and api-chat.ts
 * can both use them without an import cycle.
 *
 * None of these are REST endpoint wrappers — they're infra used by both the
 * deliberate-REST callers (multipart uploads, SSE/`/chat/send`) and by
 * lib/trpc.ts itself (`getApiBase`/`getWebSocketUrl` build the tRPC
 * WebSocket URL; `withBase` prefixes hardcoded paths like `/auth/login`
 * with the Vite base path). Nothing here migrates to tRPC — it's what tRPC
 * is built on top of at this box-scoped-router layer.
 */

import { encodePathForUrl, viteBase } from "./lib/view-url";

/**
 * Pure helper exported for testability: combine a base URL prefix and a
 * path. Kept separate from `withBase()` so the join logic can be unit-
 * tested without import.meta.env runtime dependency.
 *
 *   joinBaseAndPath("/",      "/api/foo") === "/api/foo"
 *   joinBaseAndPath("/main/", "/api/foo") === "/main/api/foo"
 *   joinBaseAndPath("/main",  "/api/foo") === "/main/api/foo"
 *   joinBaseAndPath("/main/", "api/foo")  === "/main/api/foo"
 */
export function joinBaseAndPath(base: string, p: string): string {
  const prefix = base.replace(/\/$/, "");
  if (!prefix) return p.startsWith("/") ? p : `/${p}`;
  return p.startsWith("/") ? `${prefix}${p}` : `${prefix}/${p}`;
}

/**
 * Prefix an absolute path with the Vite base URL (set via the `base` option
 * in vite.config.ts, surfaced at runtime as `import.meta.env.BASE_URL`).
 *
 * Use this any time you have a hardcoded URL like "/api/something" or
 * "/auth/login" that goes through Vite/the router. Without prefixing,
 * the router sees the first segment as the worktree name and 404s.
 *
 * In prod (base="/", the Vite default) this is a no-op — BASE_URL is "/"
 * which the helper treats as empty prefix.
 */
export function withBase(p: string): string {
  return joinBaseAndPath(viteBase(), p);
}

/** The box slug in the page's URL, "" on a page outside any box. */
export function currentBoxSlug(): string {
  const base = import.meta.env.BASE_URL; // e.g. "/main/" or "/"
  const pathname = window.location.pathname;
  // Strip the base prefix if present.
  const stripped = pathname.startsWith(base)
    ? pathname.slice(base.length - (base.endsWith("/") ? 1 : 0))
    : pathname;
  return stripped.split("/")[1] || "";
}

/**
 * Get the API base URL for the current box, derived from the URL's first
 * path segment after the Vite base path.
 *
 * In dev under the monorepo router the URL shape is
 *   /<worktree>/<box>/... → API base is /<worktree>/<box>/api
 * Vite's `base` is set to `/<worktree>/` at build/dev time and exposed via
 * import.meta.env.BASE_URL, so we strip it before parsing the box.
 *
 * In prod (and dev without a base) the URL shape is just /<box>/...
 */
export function getApiBase(): string {
  const firstSegment = currentBoxSlug();
  const prefix = import.meta.env.BASE_URL.replace(/\/$/, "");
  if (!firstSegment) return `${prefix}/api`;
  return `${prefix}/${firstSegment}/api`;
}

/**
 * Build a URL for the backend's raw `/files/<path>` route (mounted under
 * `getApiBase()`, so it's already box-scoped) — the family of call sites that
 * fetch/download a box-relative file directly rather than through
 * `apiFileUrl`/`apiImageUrl` (which additionally prefix the Vite base and
 * box slug themselves; those are for `<img src>`/link targets built without
 * an already-box-scoped `apiBase` in hand).
 *
 * `apiBase` is a parameter rather than calling `getApiBase()` internally so
 * this stays a pure, unit-testable string builder — `getApiBase()` reads
 * `window.location`, which doesn't exist under the plain-Node test
 * runner. Call sites pass `getApiBase()` (or an already-computed local).
 */
export function apiRawFileUrl(apiBase: string, path: string): string {
  return `${apiBase}/files/${encodePathForUrl(path)}`;
}

export function apiRawImageUrl(apiBase: string, path: string): string {
  return `${apiBase}/image/${encodePathForUrl(path)}`;
}

export interface ImageTransformUrlOptions {
  width?: number | undefined;
  height?: number | undefined;
  quality?: number | undefined;
  format?: "auto" | "avif" | "webp" | "jpeg" | undefined;
  fit?: "scale-down" | "contain" | "cover" | "crop" | "pad" | undefined;
  dpr?: number | undefined;
}

export function apiTransformedImageUrl({ apiBase, path, options }: {
  apiBase: string;
  path: string;
  options: ImageTransformUrlOptions;
}): string {
  const query = new URLSearchParams();
  if (options.width !== undefined) query.set("width", String(options.width));
  if (options.height !== undefined) query.set("height", String(options.height));
  if (options.fit !== undefined) query.set("fit", options.fit);
  if (options.quality !== undefined) query.set("quality", String(options.quality));
  if (options.format !== undefined) query.set("format", options.format);
  if (options.dpr !== undefined) query.set("dpr", String(options.dpr));
  return `${apiBase}/images/${encodePathForUrl(path)}?${query.toString()}`;
}

/**
 * Absolute ws:// / wss:// URL for the box's tRPC WebSocket endpoint, used by
 * the subscription `wsLink`. Built from the page origin + the box-scoped API
 * base (so it rides the same router → Vite → Fastify proxy chain SSE used),
 * upgraded to the secure scheme when the page is HTTPS.
 *
 * Carries NO credential. The browser `WebSocket` API can't set headers, so a
 * mobile device's pre-upgrade auth rides the `bbx_mobile` cookie, which the
 * browser attaches to the upgrade automatically; post-upgrade auth rides
 * tRPC's `connectionParams` (see `lib/trpc/index.ts`). The device token used
 * to be appended here as `?mobileToken=`, which put a non-expiring credential
 * into access logs and history — see `docs/mobile-contract.md` §2.
 */
export function getWebSocketUrl(): string {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return new URL(`${proto}//${window.location.host}${getApiBase()}/trpc`).toString();
}
