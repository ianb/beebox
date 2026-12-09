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
 * what was said at the time. `countProseMentions` reports how much is left.
 */
import { editableFrontmatterDocument, frontmatterFence, renderFrontmatterDocument } from "../../../cards/frontmatter.js";

export const OLD_RUNTIME = "canvas-loop";
export const NEW_RUNTIME = "dapple";
const OLD_SPECIFIER = "@ianbicking/canvas-loop";
const NEW_SPECIFIER = "@ianb/dapple";

/** A quoted module specifier naming the old package, with any subpath. */
const SPECIFIER = /(["'`])@ianbicking\/canvas-loop((?:\/[\w.-]+)*)\1/g;

export type CardPlan =
  | { kind: "unchanged" }
  | { kind: "rewrite"; after: string }
  | { kind: "refuse"; reason: string };

/** Rewrite a figure card's runtime, or say why it cannot. */
export function planFigureCard(text: string): CardPlan {
  const fence = frontmatterFence(text);
  if (fence === null) return { kind: "unchanged" };
  const document = editableFrontmatterDocument(text.slice(fence.textStart, fence.textEnd));
  if (document === null) return { kind: "refuse", reason: "frontmatter does not parse" };
  if (document.get("runtime") !== OLD_RUNTIME) return { kind: "unchanged" };
  document.set("runtime", NEW_RUNTIME);
  return { kind: "rewrite", after: renderFrontmatterDocument(document, text.slice(fence.bodyStart)) };
}

/** Rewrite old module specifiers in TypeScript source; null when none. */
export function planSource(text: string): string | null {
  if (!text.includes(OLD_SPECIFIER)) return null;
  const after = text.replace(SPECIFIER, (_m: string, ...groups: string[]) => `${groups[0] ?? ""}${NEW_SPECIFIER}${groups[1] ?? ""}${groups[0] ?? ""}`);
  return after === text ? null : after;
}

/** Mentions of the old name left after the rewrite, for the report. */
export function countProseMentions(text: string): number {
  return text.match(/canvas-loop/g)?.length ?? 0;
}
