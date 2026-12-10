/**
 * The decision for `dapple-rename-2026-12`: the drawing library canvas-loop
 * was renamed dapple (plan:dapple-split). Two things in a box name it:
 *
 * - a figure card's `runtime: canvas-loop`, which becomes `runtime: dapple`;
 * - a module specifier `@ianbicking/canvas-loop` (or a subpath such as
 *   `@ianbicking/canvas-loop/creature`) in box TypeScript, which becomes
 *   `@ianb/dapple` with the same subpath.
 *
 * Prose (Markdown bodies, chat logs, notes) keeps the old name: it records
 * what was said at the time. Box code or CSS still using a figure style hook
 * by its old `cl-` name is left for the repair agent (`usesOldHook`).
 */
import { editableFrontmatterDocument, frontmatterFence, renderFrontmatterDocument } from "../../../cards/frontmatter.js";

export const OLD_RUNTIME = "canvas-loop";
export const NEW_RUNTIME = "dapple";
const OLD_SPECIFIER = "@ianbicking/canvas-loop";
const NEW_SPECIFIER = "@ianb/dapple";

/**
 * A module specifier naming the old package, with any subpath, in module
 * syntax only: `from "…"`, a bare `import "…"`, `import("…")`, `require("…")`
 * and `declare module "…"`. Other strings (data keys, messages) keep it.
 */
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bdeclare\s+module\s+)(["'])@ianbicking\/canvas-loop((?:\/[\w.-]+)*)\2/g;

/**
 * The old figure style hooks (`--cl-card-paper`, `.cl-figure`, a `cl-figure`
 * class-list token, `data-cl-keys`), now `dapple-`. Only the library's own
 * hook names count, so an unrelated `.cl-client-list` is not flagged.
 */
const OLD_HOOK = /(?:--|\.|\bdata-|[\s"'`])cl-(?:figure|stage|canvas|card|button|btn|keys|params?|html|popup|under|trigger|text|toolbar|error|overlay|aspect)\b/;

export type CardPlan =
  | { kind: "unchanged" }
  | { kind: "rewrite"; after: string }
  | { kind: "refuse"; reason: string };

/** Rewrite a figure card's runtime, or say why it cannot. */
export function planFigureCard(text: string): CardPlan {
  const fence = frontmatterFence(text);
  if (fence === null) return { kind: "unchanged" };
  const document = editableFrontmatterDocument(text.slice(fence.textStart, fence.textEnd));
  if (document === null) {
    // Only a card that may name the old runtime is this migration's leftover.
    return text.includes(OLD_RUNTIME) ? { kind: "refuse", reason: "frontmatter does not parse" } : { kind: "unchanged" };
  }
  if (document.get("runtime") !== OLD_RUNTIME) return { kind: "unchanged" };
  document.set("runtime", NEW_RUNTIME);
  return { kind: "rewrite", after: renderFrontmatterDocument(document, text.slice(fence.bodyStart)) };
}

/** Rewrite old module specifiers in TypeScript source; null when none. */
export function planSource(text: string): string | null {
  if (!text.includes(OLD_SPECIFIER)) return null;
  const after = text.replace(SPECIFIER, (_m: string, ...groups: string[]) => {
    const [lead = "", quote = "", subpath = ""] = groups;
    return `${lead}${quote}${NEW_SPECIFIER}${subpath}${quote}`;
  });
  return after === text ? null : after;
}

/** True when box code or CSS still uses a figure style hook by its old name. */
export function usesOldHook(text: string): boolean {
  return OLD_HOOK.test(text);
}
