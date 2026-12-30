/**
 * Public type surface of `beebox/view-widgets`, in module form.
 * build-cli copies this to dist/view-widgets/index.d.ts (sibling of the
 * bundle) and the exports map names it via a `types` condition, so a box's
 * own `pnpm exec tsc` can typecheck `import { CardLink } from
 * "beebox/view-widgets"` — the engine-internal twin of this surface is
 * the ambient declaration in src/types/view-widgets.d.ts (backend code sees
 * that one; keep the two in sync).
 */
import type { ComponentType, ReactNode } from "react";
import type { Schema } from "@markdoc/markdoc";

/**
 * The props a view's default export receives, and the card/file shapes in
 * them. Re-exported from the shipped source so a plugin view typed against
 * them matches what the host passes. The path is two directories up in both
 * places this file lives (src/exports/ here, dist/view-widgets/ in a release),
 * so it resolves for a box's `tsc` as well as in-repo.
 */
export type { ViewProps, ViewCard, ViewFile } from "../../src/core/views/types.js";

export const CardLink: ComponentType<{
  cardRef: string;
  view?: string;
  params?: Record<string, string>;
  children?: ReactNode;
}>;
export const CardRef: ComponentType<{
  cardRef: string;
  view?: string;
  params?: Record<string, string>;
  children?: ReactNode;
}>;
/**
 * The app's Markdown renderer for card text. Without `trusted` the text can only
 * be read: tags and HTML show as text, links open the web only, and pictures
 * are links. `<Markdown trusted card={card}>{card.body}</Markdown>` is for text
 * the box or its person wrote: tags, card links, embeds and todos work, and
 * `card` (a view's `ViewCard` has both fields) resolves relative refs and gives
 * todos their card path and file lines. The view check rejects other ways of
 * rendering card text.
 */
export const Markdown: ComponentType<
  | {
      children: string;
      trusted: true;
      card: { path: string; bodyLineOffset: number };
      /** The type's scoped tags (`CardSchemaConfig.markdocTags`). */
      tags?: Readonly<Record<string, Schema>>;
      /** Components by the name a scoped tag's transform emits. */
      components?: Partial<Record<string, ComponentType<Record<string, unknown>>>>;
    }
  | { children: string; trusted?: false | undefined; card?: { path: string; bodyLineOffset: number }; tags?: never; components?: never }
>;
/**
 * The current records of a source, read from a view: pass a source card (from
 * the view's `cards`, matched by `_config/sources/*.source.card`) and the
 * view's own `readFile`. Each record carries the person's marks; `asOf` says
 * when the source was last read, and `failing` is set while it is failing.
 */
export function readSourceRecords(
  card: { path: string },
  readFile: (path: string) => Promise<string>,
): Promise<{
  records: Array<{ id: string; data: unknown; target?: string; at?: string; firstSeen: string; lastSeen: string; missingSince?: string; marks: Array<"seen" | "dismissed" | "starred"> }>;
  asOf: string | null;
  latest: string | null;
  failing: { kind: string; since: string } | null;
  targets: Record<string, { asOf: string | null; failing: { kind: string; since: string } | null }>;
}>;
/** Supplies the node view host (and the box slug) so widgets resolve their context in `bbx view check`. */
export const NodeViewHostProvider: ComponentType<{ boxSlug?: string; children: ReactNode }>;
