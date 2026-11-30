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

/** A frame's under placement: the still, its matrix to canvas coordinates (the `v.at` scopes, then its x and y), its `multiply` color, and the leading background's color. */
export interface UnderPlacement {
  readonly still: string;
  readonly matrix: Mat;
  readonly multiply: string | undefined;
  readonly background: string | undefined;
}

/** What the check needs to know of a node the tree cannot say: whether it is an under placement (of which still), or an HTML node. */
export interface UnderShapeLookup {
  readonly under: (n: PlaceNode) => string | undefined;
  readonly html: (n: SceneNode) => boolean;
}

const SHAPE = [
  "A frame with an under placement returns, in order (v.popup and v.buttons go at the top level or in the group):",
  "  1. v.background(color) (optional; a plain color)",
  "  2. v.at({ translate, scale }, v.place(v.still(name), x, y, { under: true })) (the v.at is optional)",
  "  3. v.group({}, [everything else])",
  "or drop `under` to draw the still on the canvas",
].join("\n");

function refuse(why: string): never {
  throw new SketchUsageError({ detail: `v.place(…, { under: true }): ${why}.\n${SHAPE}` });
}

/** `n` in plain words, as the call that made it. */
function described(n: SceneNode): string {
  switch (n.kind) {
    case "shape":
      return `a v.${n.call}`;
    case "place":
      return `a v.place of ${n.picture.kind} "${n.picture.key}"`;
    case "at":
      return "a v.at";
    case "background":
      return "a second v.background";
    case "debug":
      return "a v.debugBox";
    case "group":
    case "clip":
    case "mask":
    case "text":
    case "light":
      return `a v.${n.kind}`;
  }
}

/** The obvious fix for `n` found before the under placement, if there is one. */
function before(n: SceneNode): string {
  const fill = n.kind === "shape" && n.geom.kind === "rect" ? n.style.fill : undefined;
  if (typeof fill === "string") return `; a rect that fills the canvas is v.background(${JSON.stringify(fill)}), which may come first`;
  return "; draw it inside the group after the under placement";
}

/** What a matrix that is not a translation and a positive uniform scale does to the still. */
function misdeed(m: Mat): string {
  const [a, b, c, d] = m;
  if (Math.abs(b) > 1e-9 * Math.abs(a) || Math.abs(c) > 1e-9 * Math.abs(a)) return "rotates or skews it";
  if (a <= 0 || d <= 0) return "flips it (or scales it by 0)";
  return `stretches it (x × ${Number(a.toFixed(6))}, y × ${Number(d.toFixed(6))})`;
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
    if (node.name !== undefined || node.hitPad !== 0) refuse(`the v.at around the placement has ${node.name === undefined ? "a hitPad" : `the name "${node.name}"`}; name nothing there`);
    const [only, ...more] = node.children;
    if (only === undefined || more.length > 0) refuse(`the v.at around the placement holds ${node.children.length} drawings; it holds the placement alone, and the rest goes in the group`);
    matrix = mul(matrix, node.matrix);
    node = only;
  }
  const still = node.kind === "place" ? look.under(node) : undefined;
  if (node.kind !== "place" || still === undefined) return refuse(`found ${described(node)} where the under placement goes (first, or after the background)${before(node)}`);
  if (node.name !== undefined || node.hitPad !== 0) refuse(`the placement of still "${still}" has ${node.name === undefined ? "a hitPad" : `the name "${node.name}"`}; a still takes no pointer`);
  // `multiply` is the one look an image shows as the canvas draws it (a CSS multiply over the image).
  const plain = node.opacity === 1 && node.blend === "normal" && !node.erase && node.tint === undefined && node.material === undefined;
  if (!plain) {
    const set = Object.entries({ opacity: node.opacity !== 1, blend: node.blend !== "normal", erase: node.erase, tint: node.tint !== undefined, material: node.material !== undefined }).filter(([, on]) => on).map(([k]) => k);
    refuse(`the placement of still "${still}" sets ${set.join(", ")}; an under placement takes none of opacity, blend, erase, tint or material (multiply it may)`);
  }
  const placed = mul(matrix, [1, 0, 0, 1, node.x, node.y]);
  if (!translatesAndScales(placed)) refuse(`the v.at around still "${still}" ${misdeed(placed)}; it may only translate and scale the same on both axes`);
  return { still, matrix: placed, multiply: node.multiply, background: undefined };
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
    if (group.kind !== "group" || !plainGroup(group)) refuse(group.kind === "group" ? "the group after the under placement has options; it is v.group({}, …), with none" : `found ${described(group)} after the under placement; put it inside one v.group({}, […])`);
    if (holdsUnder(group.children, look)) refuse("the group holds another under placement; a frame has one");
    i++;
  }
  if (i < rest.length) refuse(`found ${rest.slice(i).map((n) => described(n)).join(", ")} after the group; everything else goes inside the group`);
  return placed;
}
