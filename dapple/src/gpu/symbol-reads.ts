// Which symbols cannot be cut into tiles (rasters.ts): those whose drawing at
// a pixel depends on what lies beyond the tile. A smudge or wet stroke picks up
// paint along its path; hatching measures its group's tone range; a wash bleeds
// and blurs its pigment; a lit group casts shadows across itself. Such a
// symbol, or one placing such a symbol, renders as one layer over its whole
// extent. Decided once per version.
import type { Effects } from "../core/tea.js";
import { childLists } from "../scene/nodes.js";
import type { SymbolVersion, SceneNode } from "../scene/nodes.js";

const memo = new WeakMap<SymbolVersion, boolean>();

const reads = (e: Effects | undefined): boolean => e?.wash !== undefined || e?.hatching !== undefined;

function nodeReads(n: SceneNode): boolean {
  if (n.kind === "shape") return n.style.brush?.brush.kind === "smear" || reads(n.style.effects);
  if (n.kind === "group" && (n.lighting !== undefined || reads(n.effects))) return true;
  if (n.kind === "use" && n.symbol.kind === "symbol") return readsSurroundings(n.symbol);
  return childLists(n, { mask: "both", symbols: false }).some((list) => list.some(nodeReads));
}

/** The symbol has content that reads beyond any tile it would be cut into. */
export function readsSurroundings(v: SymbolVersion): boolean {
  const hit = memo.get(v);
  if (hit !== undefined) return hit;
  const r = v.children.some(nodeReads);
  memo.set(v, r);
  return r;
}
