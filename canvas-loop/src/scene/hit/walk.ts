// The hit walk (plan:canvas-loop-layout-text-hits.subplan, Track B): which
// named drawing of a recorded scene is under a point. Pure: the answer is a
// function of the scene and the point. The walk goes topmost first (children
// last to first), carries the point into each node's own coordinates, and
// stops at the first hit area that has a named node on its path. Unnamed
// drawings are not candidates, so a label over a named pan does not block it.
// Hit areas follow what the renderer draws (areas.ts). A point that hits nothing named is walked
// again with each drawing's `hitPad` growing its hit areas. Clips cut;
// mask artwork, effects, opacity and erasing drawings take no part. No box
// kept on a container contains every hit area, so containers are always
// entered; a shape is first tested against a box around its own outline and
// stroke, so a point far from it costs no flattening (chunk B2's timing check).
// The walk answers a probe (probe.ts): one click, or every integer point
// of a frame (`hitGrid`, the `--hits` overlay), so both run the same tests.
import type { Vec2 } from "../../core/paint.js";
import { versionRect } from "../bounds.js";
import type { Scope } from "./areas.js";
import { BoxPart, GroundPart, MISS, claimParts, clipTest, shapeLeaf } from "./areas.js";
import { IDENTITY, apply, det, invert, maxScale, mul } from "../mat.js";
import type { Mat, PictureVersion, PlaceNode, Scene, SceneNode } from "../nodes.js";
import type { Hit, Probe } from "./probe.js";
import { GridProbe, PointProbe } from "./probe.js";

export type { Hit } from "./probe.js";

/** Whether a node or a picture body holds a name anywhere, kept per object: picture versions and their nodes live across frames. */
const holds = new WeakMap<SceneNode | PictureVersion, boolean>();

export function nameOf(n: SceneNode): string | undefined {
  return n.kind === "shape" || n.kind === "text" || n.kind === "at" || n.kind === "group" || n.kind === "place" ? n.name : undefined;
}

const padOf = (n: SceneNode): number => (n.kind === "shape" || n.kind === "text" || n.kind === "at" || n.kind === "group" || n.kind === "place" ? n.hitPad : 0);

/** Whether a node or a picture body holds a `hitPad` anywhere, kept per object as `holds` is. */
const pads = new WeakMap<SceneNode | PictureVersion, boolean>();

function holdsPad(n: SceneNode | PictureVersion): boolean {
  const known = pads.get(n);
  if (known !== undefined) return known;
  let found = n.kind !== "picture" && padOf(n) > 0;
  if (!found) {
    if (n.kind === "picture" || n.kind === "at" || n.kind === "group" || n.kind === "clip") found = n.children.some(holdsPad);
    else if (n.kind === "mask") found = n.body.some(holdsPad);
    else if (n.kind === "place" && n.picture.kind === "picture") found = holdsPad(n.picture);
  }
  pads.set(n, found);
  return found;
}

export function holdsName(n: SceneNode): boolean {
  const known = holds.get(n);
  if (known !== undefined) return known;
  let found = nameOf(n) !== undefined;
  if (!found) {
    if (n.kind === "at" || n.kind === "group" || n.kind === "clip") found = n.children.some(holdsName);
    else if (n.kind === "mask") found = n.body.some(holdsName);
    else if (n.kind === "place" && n.picture.kind === "picture") found = bodyHoldsName(n.picture);
  }
  holds.set(n, found);
  return found;
}

function bodyHoldsName(v: PictureVersion): boolean {
  const known = holds.get(v);
  if (known !== undefined) return known;
  const found = v.children.some(holdsName);
  holds.set(v, found);
  return found;
}

/** `s` moved into a scope with transform `m`, or undefined when `m` cannot be inverted (it draws nothing). The last point carried in is kept. */
function under(s: Scope, m: Mat): Scope | undefined {
  const inv = invert(m);
  if (inv === undefined) return undefined;
  let last: { c: Vec2; p: Vec2 } | undefined;
  const local = (c: Vec2): Vec2 => {
    if (last?.c !== c) last = { c, p: apply(inv, s.local(c)) };
    return last.p;
  };
  const matrix = mul(s.matrix, m);
  return { ...s, local, matrix, imprecise: s.imprecise || illConditioned(m) || illConditioned(matrix) };
}

/**
 * Whether a canvas point carried into these coordinates and a box carried out of them can disagree by more than the
 * grid's one point of slack: translations past 2^32 lose the fraction that places a point, and a scale 2^20 times
 * larger on one axis than the other loses it in the inverse.
 */
function illConditioned(m: Mat): boolean {
  const most = maxScale(m);
  const least = Math.abs(det(m)) / most;
  return !(Math.abs(m[4]) <= 2 ** 32 && Math.abs(m[5]) <= 2 ** 32 && most <= least * 2 ** 20);
}

function walk(nodes: readonly SceneNode[], s: Scope): void {
  for (let i = nodes.length - 1; i >= 0 && !s.probe.empty; i--) {
    const n = nodes[i];
    if (n !== undefined) node(n, s);
  }
}

/** R7: the picture's body under the placement's translation, its background on the picture's box; a pixels image by its box. */
function place(n: PlaceNode, s: Scope): void {
  if (n.erase) return;
  const inner = under(s, [1, 0, 0, 1, n.x, n.y]);
  if (inner === undefined) return;
  const v = n.picture;
  const r = versionRect(v);
  const rect = { x: r.x0, y: r.y0, w: v.width, h: v.height };
  if (v.kind === "pixels") {
    claimParts([new BoxPart(rect, inner)], { s });
    return;
  }
  walk(v.children, { ...inner, ground: { rect, matrix: inner.matrix, local: inner.local } });
}

/** A subtree with no name in it or around it holds no candidate; on the padded pass, neither does one with no pad in it or around it. */
const noCandidate = (n: SceneNode, outer: Scope): boolean => (outer.names.length === 0 && !holdsName(n)) || (outer.padded && outer.pad === 0 && !holdsPad(n));


function node(n: SceneNode, outer: Scope): void {
  if (noCandidate(n, outer)) return;
  const name = nameOf(n);
  const s: Scope = { ...outer, names: name === undefined ? outer.names : [...outer.names, name], pad: outer.padded ? Math.max(outer.pad, padOf(n)) : 0 };
  switch (n.kind) {
    case "shape":
      shapeLeaf(n, s);
      return;
    case "text":
      if (!n.erase) claimParts([new BoxPart(n.box, s)], { s });
      return;
    case "background":
      claimParts([new GroundPart(s.ground)], { s });
      return;
    case "at": {
      const inner = under(s, n.matrix);
      if (inner !== undefined) walk(n.children, inner);
      return;
    }
    case "group":
      walk(n.children, n.clip === undefined ? s : { ...s, probe: s.probe.within(clipTest(n.clip, s)) });
      return;
    case "clip":
      walk(n.children, { ...s, probe: s.probe.within(clipTest(n.shapes, s)) });
      return;
    case "mask":
      walk(n.body, s);
      return;
    case "place":
      place(n, s);
      return;
    case "light":
    case "debug":
      return;
  }
}

/** Both passes over `probe`: unpadded, then, on the points still open, with pads (`padded` runs between them). */
function walkPasses(scene: Scene, a: { probe: Probe; padded?: () => void }): void {
  const identity = (c: Vec2): Vec2 => c;
  const root: Scope = { probe: a.probe, matrix: IDENTITY, local: identity, ground: { rect: { x: 0, y: 0, w: scene.width, h: scene.height }, matrix: IDENTITY, local: identity }, names: [], pad: 0, padded: false, imprecise: false };
  walk(scene.children, root);
  a.padded?.();
  walk(scene.children, { ...root, padded: true });
}

/**
 * The named drawing under `point` (canvas coordinates) in `scene`: topmost first, innermost name first. A point that
 * hits nothing named is tried again with each drawing's `hitPad`, so padding only catches near misses: every point
 * that hits a drawing hits it whatever the pads around.
 */
export function hitTest(scene: Scene, point: Vec2): Hit {
  const probe = new PointProbe(point);
  walkPasses(scene, { probe });
  return probe.hit ?? MISS;
}

/** The hit at every integer point (x, y), 0 ≤ x < ceil(width), 0 ≤ y < ceil(height), row-major, and whether the pad pass gave it: the same walk as `hitTest`. */
export function hitGrid(scene: Scene, size: { width: number; height: number }): { hits: readonly (Hit | undefined)[]; padded: Uint8Array } {
  const probe = new GridProbe(size);
  walkPasses(scene, {
    probe,
    padded: () => {
      probe.pass = 1;
    },
  });
  return { hits: probe.hits, padded: probe.padded };
}
