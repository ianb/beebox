// The one shape of a frame that places a still `under: true` (plan:canvas-loop-tiles,
// Track 1), checked on the tree `draw` returns: at most one leading plain-color
// background; the under placement alone inside `v.at` scopes that amount to a
// translation and a positive uniform scale, with nothing on it that changes how
// it composites; then one `v.group({}, …)` holding everything else. HTML nodes
// may sit anywhere at the top. Because everything else is inside the group, no
// blend, erase or smudge there reads the still, in any runtime, so a host may
// show the still as an image beneath the canvas.
import { SketchUsageError } from "../../core/errors.js";
import { IDENTITY, mul } from "../mat.js";
import type { GroupNode, Mat, PlaceNode, SceneNode } from "../nodes.js";

/** A frame's under placement: the still, its matrix to canvas coordinates (the `v.at` scopes, then its x and y), and the leading background's color. */
export interface UnderPlacement {
  readonly still: string;
  readonly matrix: Mat;
  readonly background: string | undefined;
}

/** What the check needs to know of a node the tree cannot say: whether it is an under placement (of which still), or an HTML node. */
export interface UnderShapeLookup {
  readonly under: (n: PlaceNode) => string | undefined;
  readonly html: (n: SceneNode) => boolean;
}

const SHAPE =
  "a frame with an under placement has exactly this shape: [v.background(color)?, v.at(…, v.place(v.still(name), x, y, { under: true })), v.group({}, [everything else])]; " +
  "the v.at scopes around the placement only translate and scale the same on both axes (by more than 0), " +
  "neither they nor the placement have a name, and the placement has no opacity, blend, erase, tint, multiply or material; " +
  "v.popup and v.buttons may sit anywhere; or drop `under` to draw the still on the canvas";

function refuse(why: string): never {
  throw new SketchUsageError({ detail: `v.place(…, { under: true }): ${why}; ${SHAPE}` });
}

/** Whether the tree holds an under placement (picture bodies hold none: `place` refuses one there). */
export function holdsUnder(nodes: readonly SceneNode[], look: UnderShapeLookup): boolean {
  return nodes.some((n) => {
    switch (n.kind) {
      case "place":
        return look.under(n) !== undefined;
      case "at":
      case "group":
      case "clip":
        return holdsUnder(n.children, look);
      case "mask":
        return holdsUnder(n.mask, look) || holdsUnder(n.body, look);
      case "shape":
      case "text":
      case "background":
      case "light":
      case "debug":
        return false;
    }
  });
}

/** Whether `m` is a translation and a positive uniform scale (to a part in a billion). */
function translatesAndScales(m: Mat): boolean {
  const [a, b, c, d] = m;
  const eps = 1e-9 * Math.abs(a);
  return a > 0 && Math.abs(a - d) <= eps && Math.abs(b) <= eps && Math.abs(c) <= eps;
}

/** The under placement reached through `n`'s `v.at` chain, with its matrix; refused when the chain is anything else. */
function underChain(n: SceneNode, look: UnderShapeLookup): UnderPlacement {
  let node = n;
  let matrix: Mat = IDENTITY;
  while (node.kind === "at") {
    if (node.name !== undefined || node.hitPad !== 0) refuse(`a v.at around the placement has a name or hitPad ("${node.name ?? ""}")`);
    const [only, ...more] = node.children;
    if (only === undefined || more.length > 0) refuse(`the v.at around the placement holds ${node.children.length} drawings; it holds the placement alone`);
    matrix = mul(matrix, node.matrix);
    node = only;
  }
  const still = node.kind === "place" ? look.under(node) : undefined;
  if (node.kind !== "place" || still === undefined) return refuse(`the under placement (in its v.at scopes) comes first, after an optional background; found a ${node.kind}`);
  if (node.name !== undefined || node.hitPad !== 0) refuse(`the placement of still "${still}" has a name or hitPad`);
  const plain = node.opacity === 1 && node.blend === "normal" && !node.erase && node.tint === undefined && node.multiply === undefined && node.material === undefined;
  if (!plain) refuse(`the placement of still "${still}" has opacity, blend, erase, tint, multiply or material`);
  const placed = mul(matrix, [1, 0, 0, 1, node.x, node.y]);
  if (!translatesAndScales(placed)) refuse(`the v.at scopes around still "${still}" turn, skew, flip or stretch it (matrix [${placed.map((x) => Number(x.toFixed(6))).join(", ")}])`);
  return { still, matrix: placed, background: undefined };
}

const plainGroup = (n: GroupNode): boolean =>
  n.name === undefined && n.hitPad === 0 && n.opacity === 1 && n.blend === "normal" && n.effects === undefined && n.lighting === undefined && n.clip === undefined;

/**
 * The frame's under placement, or undefined when the frame has none. A frame
 * that has one in any other shape is refused with one error that prints the
 * shape.
 */
export function underShape(nodes: readonly SceneNode[], look: UnderShapeLookup): UnderPlacement | undefined {
  if (!holdsUnder(nodes, look)) return undefined;
  const rest = nodes.filter((n) => !look.html(n));
  let i = 0;
  const first = rest[0];
  let background: string | undefined;
  if (first?.kind === "background") {
    if (typeof first.paint !== "string") return refuse("the leading v.background is a gradient; it must be a plain color");
    background = first.paint;
    i++;
  }
  const chain = rest[i];
  if (chain === undefined) return refuse("the frame ends before the under placement");
  const placed = { ...underChain(chain, look), background };
  i++;
  const group = rest[i];
  if (group !== undefined) {
    if (group.kind !== "group" || !plainGroup(group)) refuse(`after the under placement comes one v.group({}, …) with no options, not ${group.kind === "group" ? "a group with options" : `a ${group.kind}`}`);
    if (holdsUnder(group.children, look)) refuse("the group holds another under placement; a frame has one");
    i++;
  }
  if (i < rest.length) refuse(`after the group come ${rest.length - i} more drawings; everything else goes inside the group`);
  return placed;
}
