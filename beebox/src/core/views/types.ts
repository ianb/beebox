/**
 * Types for agent-generated views.
 *
 * Views are .tsx files in views/ that agents write. They get compiled
 * server-side with esbuild and rendered in the browser.
 */

import type { ReportActivity } from "../chat/card-activity.js";
import type { ViewState } from "../../shared/view-state.js";

export type { ViewState, ViewStateValue } from "../../shared/view-state.js";

export interface ViewHistory {
  readonly state: ViewState;
  readonly canPush: boolean;
  pushState: (next: ViewState) => "pushed" | "replaced" | "rejected";
  replaceState: (next: ViewState) => void;
}

interface ViewImageBaseOptions {
  fit?: "scale-down" | "contain" | "cover" | "crop" | "pad";
  quality?: number;
  format?: "auto" | "avif" | "webp" | "jpeg";
  dpr?: number;
}

export type ViewImageOptions = ViewImageBaseOptions & (
  | { width: number; height?: number }
  | { width?: number; height: number }
);

export interface ViewProps {
  /** `"strip"` when drawn in the conversation strip, else `"page"`. */
  mode?: "page" | "strip";
  cards: ViewCard[];
  /** Metadata for non-card files matched by the dependency globs. */
  files: ViewFile[];
  /**
   * Call an external provider API (replicate, mistral, anthropic, openai, openrouter)
   * through the box's authenticated adapter — the server injects the API
   * key from the box's granted secret store entry; the browser never
   * sees it, and CORS doesn't apply. `path` accepts upstream absolute
   * URLs (polling URLs) — the origin is stripped and routed via the
   * adapter. The rest of the options object is standard RequestInit.
   */
  adapterFetch: (adapter: string, opts: { path: string } & RequestInit) => Promise<Response>;
  /**
   * Fetch a box file's text content; pass {start, end} byte offsets for a
   * slice, or a negative start for a tail (start: -65536 → last 64KB).
   */
  readFile: (path: string, opts?: { start?: number; end?: number }) => Promise<string>;
  /** URL for a box file — use for <img src>, <audio src>, download links. */
  fileUrl: (path: string) => string;
  /** URL for a bounded, cached image representation. Keep fileUrl(path) for full-resolution links. */
  imageUrl: (path: string, options: ViewImageOptions) => string;
  /**
   * Create or overwrite a box file (parent dirs created); returns the new
   * ViewFile. Does NOT commit. Conflict-safe saves pass {expect}: the
   * ViewFile you read (write fails 412 → ViewFileConflictError carrying
   * the current state if someone else changed it) or "absent"
   * (create-only — fails if the file appeared).
   */
  writeFile: (
    path: string,
    opts: { content: string; expect?: ViewFile | "absent" }
  ) => Promise<ViewFile>;
  /** Append to a box file (created when missing); same {expect} semantics. */
  appendFile: (
    path: string,
    opts: { content: string; expect?: ViewFile | "absent" }
  ) => Promise<ViewFile>;
  /**
   * Commit a file and its attachments (a card commits with its attach
   * scope; an attach-scope file commits with its owning card + scope) —
   * nothing else. Call at meaningful boundaries, not per keystroke;
   * box housekeeping sweeps anything left uncommitted.
   */
  commitFile: (path: string, message: string) => Promise<{ committed: boolean; hash?: string }>;
  /**
   * Run a box trick from a button and get the JSON it printed. The trick must
   * name this view: `export const views = ["<this file's name>"]`. Call it in
   * the press handler; without a recent press it rejects. It rejects with an
   * Error whose message can be shown to the person. Absent where there is no
   * box server, such as a published page.
   */
  runTrick?: (trick: string, input?: unknown) => Promise<unknown>;
  navigate: (path: string) => void;
  boxSlug: string;
  /** Query parameters from the view URL (e.g., path, custom filters). */
  params: Record<string, string>;
  /** Explicit, JSON-safe navigation state owned by this authored view. */
  viewHistory: ViewHistory;
  /**
   * Report user activity on this card to the chat's companion-pane accumulator,
   * with an optional free-text detail. A no-op outside the companion pane
   * (inline/page renders), so always safe to call.
   */
  reportActivity: ReportActivity;
}

export interface ViewCard {
  path: string;
  /** Card type, from the filename (`Foo.<type>.card`). */
  type: string;
  /** Frontmatter fields (body and type excluded). */
  frontmatter?: Record<string, unknown>;
  /** Markdown body. */
  body?: string;
  /**
   * File lines before the body (the frontmatter block). `Markdown` takes it
   * with `path` so a todo in the body knows its file line.
   */
  bodyLineOffset: number;
  /** Files in this card's attach scope (deep), box-relative, with size/mtime. */
  attachments?: ViewFile[];
}

/**
 * File metadata delivered to a view. Content is fetched on demand via
 * readFile()/fileUrl() — attachments can be huge or binary, so nothing is
 * eagerly inlined.
 */
export interface ViewFile {
  path: string;
  size: number;
  mtimeMs: number;
  /** Version token (mtime+size). Pass back via writeFile {expect} for conflict-safe saves. */
  etag: string;
  /**
   * Git working-tree state: "dirty" (tracked, uncommitted changes) or
   * "untracked" (git has never seen it). Absent = committed and clean.
   */
  gitStatus?: "dirty" | "untracked";
}

export type ViewMode = "page" | "chat" | "strip";

/**
 * How the card surface frames a view. `"inset"` (the default) pads the view
 * like the built-in card renderers; `"full-bleed"` runs it to the card's edges
 * for maps, wide tables, and image grids.
 */
export type ViewLayout = "inset" | "full-bleed";

export interface ViewMeta {
  name: string;
  slug: string;
  description: string;
  dependencies: string[];
  modes: ViewMode[];
  layout: ViewLayout;
  /** Card types this view renders — bound on card pages, peeks, and view: links. */
  rendersCardTypes: string[];
  /** The view is being tried out: a link or the view chooser opens it, and it is never the default. */
  trial: boolean;
  /** Named inputs `bbx view check` renders the view with, from its `checkStates` export. */
  checkStates: DeclaredCheckState[];
  /**
   * Set when a metadata export failed validation; the other fields are then
   * the defaults, and `description` says the same. `bbx view check` fails on it.
   */
  metadataError?: string;
  /**
   * Set when the view does not compile, or throws when it is imported: the
   * error text. `rendersCardTypes` and `modes` are then the claim the view
   * keeps while it is broken (`webapp/views/compiler/claim.ts`).
   */
  loadError?: string;
  lastModified: string;
}

/**
 * One entry of a view's `checkStates` export: a name, and the card path and
 * view parameters the view is opened with in that state
 * (plan:view-declared-check-states).
 */
export interface DeclaredCheckState {
  name: string;
  /** The card the view is opened on, given to it as `params.path`. */
  path: string;
  /** Other view parameters. */
  params?: Record<string, string> | undefined;
}
