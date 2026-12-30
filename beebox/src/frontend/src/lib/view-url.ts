/**
 * Parsing and serialization for view URLs.
 *
 * View URLs are file-path-based:
 *   view:_content/notes/foo.md?view=markdown&zoom
 *
 * The path is always a file path relative to the box root.
 *
 * Reserved query keys — never passthrough `params`:
 *  - `view`: the viewer override.
 *  - `viewState`: authored-view navigation state (JSON).
 *  - `fragment`: a place inside the target (`ViewTarget.fragment`), the
 *    serialized form of a ref's `#…` suffix. Reserved 2026-10-18; before that
 *    it was a passthrough param, and no code read `params.fragment`.
 * A ref's `#fragment` is carried as the `fragment` key, not a URL `#`, so a
 * file name containing `#` keeps working wherever targets are stored.
 */

// Relative (not the `@shared` alias) so this lib resolves under the test
// runner's Node resolution too — view-url is unit-tested outside the bundler.
import { boxRelativePath } from "../../../shared/box-path.js";
import { isUrlRef, parseRef, resolveRefPath } from "../../../shared/ref-path/core.js";
import type { ControlAction } from "./ui-scan/types.js";
import { assertViewState, validateViewState, type ViewState } from "@shared/view-state";

export { validateViewState } from "@shared/view-state";
export type { ViewState, ViewStateValue } from "@shared/view-state";

export interface ViewTarget {
  /** File path relative to box root */
  path: string;
  /** Explicit ?view= override (viewer name) */
  viewer: string | null;
  /** Remaining query params (excluding the reserved `view` key) */
  params: Record<string, string>;
  /** Authored-view navigation state from the reserved `viewState` key. */
  viewState: ViewState | null;
  /**
   * A place inside the target, as written after `#` in a ref: an element id
   * (`where-things-stand`, a rendered heading id) or a search section path
   * (starts with `/`: `/Plan/Status`, `~N` on repeats). Absent: the top.
   * Resolved by `lib/fragment-target.ts`.
   */
  fragment?: string;
  /**
   * `?full=1`: open the card alone on a wide screen, with no chat beside it. It
   * says how to open, so the workspace acts on it once and does not keep it
   * (`withoutFull`). A phone always shows one card, and ignores it.
   */
  full?: true;
}

/** The target without its `full` request. */
export function withoutFull(target: ViewTarget): ViewTarget {
  const { full: _full, ...rest } = target;
  return rest;
}

/** The target without its fragment (`exactOptionalPropertyTypes` forbids `fragment: undefined`). */
export function withoutFragment(target: ViewTarget): ViewTarget {
  const { fragment: _fragment, ...rest } = target;
  return rest;
}

/**
 * Optional context a navigation source can pass alongside a ViewTarget. The
 * target itself is serializable (URL-bound); the hint carries out-of-band
 * context like a human-friendly label for the originating link text, which
 * consumers can use for tab titles, breadcrumbs, etc.
 */
export interface NavigateHint {
  /** Human-friendly label (e.g. the clicked link's text). */
  label?: string;
}

/**
 * Parse a view URL value (the part after "view:") into a structured ViewTarget.
 */
export function parseViewUrl(raw: string): ViewTarget {
  // Strip "view:" prefix if present
  const value = raw.startsWith("view:") ? raw.slice(5) : raw;

  const qIndex = value.indexOf("?");
  const rawPath = qIndex !== -1 ? value.slice(0, qIndex) : value;
  // ViewTarget.path is, by contract, the canonical box-root-relative form, and
  // consumers compare it for exact equality against `file-change` events. Card
  // refs are conventionally written with a leading slash (`view:/_content/Foo.card`),
  // so normalize at this parse boundary. Without it a leading-slash path loads on
  // mount (card.get tolerates it) but never matches a `file-change` event, so the
  // companion pane silently stops live-updating. See src/shared/box-path.ts.
  const path = boxRelativePath(rawPath);
  return { path, ...parseViewQuery(qIndex === -1 ? "" : value.slice(qIndex + 1)) };
}

/**
 * Parse the query-string portion of a content/view URL into the reserved keys
 * (`view`, `viewState`, `fragment`, `full=1`) and the remaining passthrough params. Shared by
 * `parseViewUrl` (box-root-normalized) and `resolveContentTarget`
 * (document-relative), which differ only in how they treat the path part.
 */
function parseViewQuery(query: string): Omit<ViewTarget, "path"> {
  const params: Record<string, string> = {};
  let viewer: string | null = null;
  let viewState: ViewState | null = null;
  let fragment = "";
  let full = false;
  if (query !== "") {
    const search = new URLSearchParams(query);
    for (const [key, val] of search.entries()) {
      if (key === "view") {
        viewer = val;
      } else if (key === "viewState") {
        viewState = parseViewState(val);
      } else if (key === "fragment") {
        fragment = val;
      } else if (key === "full" && val === "1") {
        full = true;
      } else {
        params[key] = val;
      }
    }
  }
  return { viewer, params, viewState, ...(fragment === "" ? {} : { fragment }), ...(full ? { full } : {}) };
}

function parseViewState(value: string): ViewState | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (validateViewState(parsed)) return parsed;
  } catch (error) {
    // The warning below covers malformed JSON and invalid JSON shapes alike.
    void error;
  }
  console.warn("Ignoring invalid authored-view state from URL");
  return null;
}

/**
 * markdown-it's link normalization, made box-aware. markdown-it percent-encodes
 * every destination, so `[a](<Beach walk.md>)` would reach the in-box resolver
 * as `Beach%20walk.md` and name a file with a literal `%20`. An in-box link is
 * a box ref, not a URL, so it is handed over decoded (`x%20y.md` means
 * `x y.md`, as in CommonMark); an external URL keeps markdown-it's `encode`.
 */
export function normalizeMarkdownLink(url: string, encode: (url: string) => string): string {
  if (isUrlRef(url)) return encode(url);
  // Only the path is decoded: the query and fragment stay as written, and
  // their readers (`URLSearchParams`) decode them once themselves.
  const cut = url.search(/[#?]/);
  const pathPart = cut === -1 ? url : url.slice(0, cut);
  const suffix = cut === -1 ? "" : url.slice(cut);
  try {
    return decodeURI(pathPart) + suffix;
  } catch (_e) {
    // A malformed escape (`100%.md`) is not an escape at all: keep the text.
    return url;
  }
}

/**
 * Turn a markdown link/image href — a box path that may be leading-slash
 * absolute or document-relative, and may carry `?view=`/params and a
 * `#fragment` — into a ViewTarget, resolving the path part against `basePath`.
 * The ref is split (`parseRef`) BEFORE resolution so a leading slash stays
 * meaningful (absolute vs relative); routing the whole href through
 * `parseViewUrl` would strip it (`boxRelativePath`) and mis-resolve absolute
 * paths as document-relative.
 *
 * The `#fragment` is percent-decoded once (markdown-it leaves it encoded, see
 * `normalizeMarkdownLink`), so `#notes%2D1` names the id `notes-1`. It wins over
 * a `?fragment=` in the same href: `#` is the ref form, the query key only its
 * serialization.
 *
 * `null` when the path escapes the box root — there is no target to navigate to
 * or embed; see `resolveRelativePath`.
 */
export function resolveContentTarget(basePath: string | undefined, href: string): ViewTarget | null {
  const ref = parseRef(href);
  const path = resolveRelativePath(basePath, ref.path);
  if (path === null) return null;
  const target: ViewTarget = { path, ...parseViewQuery(ref.query ?? "") };
  const fragment = ref.fragment === undefined ? "" : decodeFragment(ref.fragment);
  return fragment === "" ? target : { ...target, fragment };
}

function decodeFragment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch (_e) {
    // A malformed escape (`#100%`) is not an escape at all: keep the text.
    return raw;
  }
}

/**
 * Serialize a ViewTarget back into a view URL string (without the "view:" prefix).
 */
export function serializeViewUrl(target: ViewTarget): string {
  const parts: string[] = [];
  if (target.viewer) parts.push(`view=${encodeURIComponent(target.viewer)}`);
  if (target.viewState && Object.keys(target.viewState).length > 0) {
    assertViewState(target.viewState);
    parts.push(`viewState=${encodeURIComponent(JSON.stringify(target.viewState))}`);
  }
  if (target.fragment !== undefined && target.fragment !== "") parts.push(`fragment=${encodeURIComponent(target.fragment)}`);
  if (target.full) parts.push("full=1");
  for (const [k, v] of Object.entries(target.params)) {
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }
  const qs = parts.join("&");
  return qs ? `${target.path}?${qs}` : target.path;
}

/** Supply authored state to TanStack Router; its search serializer encodes JSON. */
export function viewStateSearchValue(state: ViewState | null): ViewState | undefined {
  if (state === null || Object.keys(state).length === 0) return undefined;
  assertViewState(state);
  return state;
}

/**
 * Resolve a relative path against a base document's path (like a filesystem
 * would). `basePath` is the path of the containing document — the filename on
 * the end is stripped and `relative` is resolved against the remaining dir.
 * Empty/undefined `basePath` treats `relative` as already box-root-relative.
 *
 * Special case: if `relative` starts with `attach/`, the prefix is resolved
 * against the base card's attach scope (`<basename>.attach/`) instead of the
 * base's directory.
 *
 * Thin wrapper over the shared ref algebra (`src/shared/ref-path/core.ts`) — the one
 * home for these rules, backend and frontend alike. Returns `null` when the
 * path climbs out of the box root: fail-closed, never clamped to the root as
 * this function did until 2026-07-30 (clamping silently rendered a *different*
 * file than the ref named). Callers must degrade visibly — a link that doesn't
 * navigate, an image that shows broken — never substitute a guess.
 */
export function resolveRelativePath(basePath: string | undefined, relative: string): string | null {
  // `kind: "card"` unconditionally: this resolver serves card views and plain
  // `.md` documents alike, and the `attach/` prefix has always been honored for
  // both here (`cardBasename` leaves a non-`.card` filename intact, so
  // `notes.md` + `attach/x` → `notes.md.attach/x` exactly as before).
  return resolveRefPath({ fromPath: basePath, ref: relative, kind: "card" });
}

/** The `control:` scheme: a pointer at a control in the running interface. */
const CONTROL_SCHEME = "control:";

/**
 * A `control:` link, parsed. The id is an address into the live DOM
 * (`src/frontend/src/lib/ui-scan/resolve.ts`); it is NOT validated here, so an
 * ill-formed one classifies as `control` and renders broken at the point of use
 * rather than silently becoming an inert `<a href="control:…">`.
 */
export interface ControlHref {
  kind: "control";
  /** The `bbx-`-prefixed DOM id the pointer names. Never empty. */
  id: string;
  /** What the pointer asks the app to do. `point` unless another was given. */
  action: ControlAction;
  /** Agent-authored line shown beside the link, or null. */
  description: string | null;
  /**
   * The `action` value that was not understood, when one was given and the
   * pointer degraded to `point`; null when the action was honored. A typo
   * degrades the pointer rather than killing the whole link, and the renderer
   * says so in the tooltip — degraded, but never silently.
   */
  unknownAction: string | null;
}

/** The markdown link target for the box's Browser page. */
const BOX_BROWSER_HREF = "box-browser:";

function isControlAction(value: string): value is ControlAction {
  return value === "point" || value === "focus" || value === "reveal";
}

/**
 * Parse `control:<id>[?action=…&description=…]`. An empty id has nothing to
 * point at, so it falls through to the existing malformed-input path
 * (`external`), exactly as an empty href does.
 */
function classifyControlHref(href: string): ControlHref | { kind: "external" } {
  const value = href.slice(CONTROL_SCHEME.length);
  const qIndex = value.indexOf("?");
  const id = qIndex === -1 ? value : value.slice(0, qIndex);
  if (id === "") return { kind: "external" };
  const params = new URLSearchParams(qIndex === -1 ? "" : value.slice(qIndex + 1));
  const rawAction = params.get("action");
  const rawDescription = params.get("description");
  const known = rawAction !== null && isControlAction(rawAction);
  return {
    kind: "control",
    id,
    action: known ? rawAction : "point",
    description: rawDescription === null || rawDescription === "" ? null : rawDescription,
    unknownAction: rawAction === null || known ? null : rawAction,
  };
}

/**
 * Classify a markdown link href. A box file/card is referenced by a plain
 * relative or box-root-absolute path (`_content/x.card`, `/_content/x.card`); callers
 * `preventDefault` and hand a `relative` result to `onNavigate`. Anything with a
 * URL scheme, an anchor, or empty is `external` (a normal link).
 *
 * `control:` points at a control in the running interface rather than at
 * content — `control:bbx-composer-mic?action=point` — and is rendered by
 * `components/ControlPointer.tsx`. It is checked before the generic scheme test
 * below, which would otherwise send it down the `external` branch and render a
 * dead `<a href="control:…">`.
 *
 * `box-browser:` is the box's Browser page, written by the agent when it asks
 * the person to do a step there (the `browser` skill). The agent cannot
 * know the page's address under a dev router's outer prefix, and a root-absolute
 * path would be read as a box file.
 *
 * `legacy-view` is the retired `view:` scheme. It no longer routes anywhere; it
 * exists only so renderers can draw a visibly-broken "needs migration" marker
 * instead of a silently-inert `<a href="view:…">`. Removable once all controlled
 * boxes are migrated off `view:`.
 */
export function classifyMarkdownHref(
  href: string,
):
  | { kind: "legacy-view"; raw: string }
  | ControlHref
  | { kind: "box-browser" }
  | { kind: "relative"; path: string }
  | { kind: "external" } {
  if (href.startsWith("view:")) return { kind: "legacy-view", raw: href };
  if (href === BOX_BROWSER_HREF) return { kind: "box-browser" };
  if (href.startsWith(CONTROL_SCHEME)) return classifyControlHref(href);
  // Protocol-relative (`//host/x`) and any URL scheme (http:, mailto:, tel:,
  // data:, …) are external, not in-box paths.
  if (isUrlRef(href)) return { kind: "external" };
  // Anchors and empty hrefs are not navigations.
  if (href.startsWith("#") || href === "") return { kind: "external" };
  return { kind: "relative", path: href };
}

/**
 * Rewrite a markdown image `src` into a stable URL that doesn't depend on the
 * page URL. Inputs we accept:
 *
 *  - `http(s)://...`, `data:`, protocol-relative `//...` — pass through
 *  - `api/files/<path>` or `/api/files/<path>` — back-compat form, treat the
 *    rest as box-root-relative
 *  - `/_content/foo.png` — leading `/` means box-root-relative
 *  - `images/foo.png`, `../sibling/foo.png` — document-relative, resolved
 *    against `basePath`
 *
 * Output is always `<base>/<boxSlug>/api/image/<resolved>` for in-box paths,
 * where `<base>` is the Vite base URL (e.g. `/main` under the dev router, ``
 * in prod). This makes the rendered `<img>` work whether the markdown is
 * shown in chat, browse, or any deeper URL. The `/api/image/` route (not
 * `/api/files/`) is the canonical image URL: it serves a raw image file
 * directly AND dereferences an `.image.card` to its attached binary (via
 * `filename.ref`), so `![](…/foo.image.card)` renders instead of 404ing on the
 * card file (`/api/files/` refuses to serve `.card` files).
 */
export function resolveImageSrc(
  src: string,
  { boxSlug, basePath }: { boxSlug: string | undefined; basePath: string | undefined },
): string {
  if (src === "") return src;
  if (isUrlRef(src)) return src;

  // Accept the legacy `/api/files/<path>` and `/api/image/<path>` forms as a
  // hint that the rest is already box-root-relative; both re-emit through the
  // canonical image route.
  const apiPrefix = ["/api/files/", "api/files/", "/api/image/", "api/image/"].find((p) =>
    src.startsWith(p),
  );
  const path = apiPrefix
    ? boxRelativePath(src.slice(apiPrefix.length))
    : resolveRelativePath(basePath, src);
  // Fail-closed (see `resolveRelativePath`): a src that climbs out of the box
  // names no servable file. An empty src renders as the browser's broken-image
  // affordance plus the alt text — visibly wrong, which is the point; the old
  // clamp-to-root quietly displayed some other image instead.
  if (path === null) return "";
  return apiImageUrl(boxSlug ?? "", path);
}

/**
 * If `src` is an external image URL (http(s) or protocol-relative), return the
 * box's `/api/proxy-image` URL that re-fetches it server-side; otherwise
 * undefined. Used as an on-error fallback for markdown images: the browser
 * hot-links the origin first, and only routes through the proxy (which sends a
 * matching Referer and no box cookie, defeating naive hot-link blockers) if the
 * direct load fails. Mirrors the frozen-page fallback in `proxy-image.ts`.
 *
 * Box-relative paths return undefined — they're served directly and the proxy
 * (which requires an absolute http(s) target) would only reject them.
 */
export function externalImageProxyUrl(src: string, boxSlug: string | undefined): string | undefined {
  // Protocol-relative `//host/x.png` resolves against the page protocol in the
  // browser; the proxy needs an absolute scheme, so assume https.
  const absolute = src.startsWith("//") ? `https:${src}` : src;
  if (!/^https?:\/\//i.test(absolute)) return undefined;
  const base = viteBase().replace(/\/$/, "");
  return `${base}/${boxSlug ?? ""}/api/proxy-image?url=${encodeURIComponent(absolute)}`;
}

/**
 * Percent-encode a box-relative path for use in a URL, segment by segment —
 * `encodeURIComponent` on the whole string would also escape the `/`
 * separators. Without this, a path segment containing `#`, `?`, or `%`
 * breaks a URL built by plain concatenation: `#` truncates it at the
 * fragment, `?` truncates it at the query string, and a literal `%` is
 * reinterpreted as the start of a percent-escape by whatever parses the URL.
 */
export function encodePathForUrl(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/**
 * Build a URL for an in-box file served by the backend's `/api/files/<path>`
 * route, prefixed with Vite's BASE_URL so it works under the dev router's
 * `/<worktree>/` path prefix and in prod (where BASE_URL is `/`).
 *
 * Use this any time you have a box-relative file path (e.g. a landmark
 * symbol, an attached image) and need to render it as an `<img src>` or hand
 * it to the browser as a fetchable URL. Building the path by hand (e.g.
 * `/${boxSlug}/api/files/${path}`) skips the base prefix and 404s the router.
 */
export function apiFileUrl(boxSlug: string, path: string): string {
  const base = viteBase().replace(/\/$/, "");
  return `${base}/${boxSlug}/api/files/${encodePathForUrl(path)}`;
}

/**
 * Build a URL for an in-box image served by the backend's `/api/image/<path>`
 * route — the canonical image URL. Unlike `apiFileUrl`, this route resolves an
 * `.image.card` to its attached binary (and serves a raw image file directly),
 * so it works whether the image is stored raw or wrapped in a card. Prefer this
 * for anything rendered as an `<img src>`; use `apiFileUrl` for non-image files.
 */
export function apiImageUrl(boxSlug: string, path: string): string {
  const base = viteBase().replace(/\/$/, "");
  return `${base}/${boxSlug}/api/image/${encodePathForUrl(path)}`;
}

// Read Vite's base URL. Wrapped so the bare `import.meta.env` access doesn't
// crash in plain Node (test runners, the `bbx view check` widget bundle) where
// `import.meta.env` is undefined.
export function viteBase(): string {
  try {
    // import.meta.env is Vite-typed (vite/client); the try/catch guards the
    // plain-Node case where the whole `env` object is undefined at runtime.
    return import.meta.env.BASE_URL;
  } catch (_e) {
    // import.meta.env is undefined in plain-Node test runners (see above).
    return "/";
  }
}
