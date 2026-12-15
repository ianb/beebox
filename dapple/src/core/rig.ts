// Pose a character made of pieces on a parent tree: each piece turns about its pivot on its parent, and its
// children turn with it. Pure forward kinematics, for a character cut from a drawing (`cli partmap`) or built
// by hand; the figure keeps the drawing, draw order and any decoration (pins, tabs) to itself.
import { radians } from "./angles.js";
import { SketchUsageError } from "./errors.js";
import type { Vec2 } from "./paint.js";

/** A 2D transform in the `[a, b, c, d, e, f]` form `d.group({ matrix })` takes: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type RigMatrix = readonly [number, number, number, number, number, number];

/** One piece of a rig: its parent (null for the root) and the point, in source pixels, it turns about. */
export interface RigPiece {
  readonly id: string;
  readonly parent: string | null;
  readonly pivot: Vec2;
}

/** Angles in degrees, each relative to the piece's parent (the root's about its own pivot), and a move for the whole character. */
export interface RigPose {
  readonly angles?: Readonly<Record<string, number>>;
  readonly offset?: Vec2;
}

/** m·n: first n, then m. */
const compose = (m: RigMatrix, n: RigMatrix): RigMatrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
/** A turn by `a` degrees about point `p`. */
const turnAbout = (p: Vec2, a: number): RigMatrix => {
  const c = Math.cos(radians(a)), s = Math.sin(radians(a));
  return [c, s, -s, c, p[0] - c * p[0] + s * p[1], p[1] - s * p[0] - c * p[1]];
};

/**
 * Each piece's transform for a pose, as the rig's pieces in the rig's order, each with a matrix from
 * source pixels to posed source pixels: draw the piece (its outline, or its cutout placed at its box
 * corner) inside `d.group({ matrix })`. A piece turns by its angle about its pivot after its parent's
 * transform; the root turns about its own pivot, then the whole character moves by `offset`. An empty pose
 * leaves every piece where the source has it. A missing parent, a cycle or other than one root is an error.
 */
export function poseRig<P extends RigPiece>(rig: readonly P[], pose: RigPose): { piece: P; matrix: RigMatrix }[] {
  const byId = new Map(rig.map((p) => [p.id, p] as const));
  const roots = rig.filter((p) => p.parent === null);
  if (roots.length !== 1) throw new SketchUsageError({ detail: `poseRig: a rig needs exactly one piece with parent null (found ${roots.length})` });
  const placed = new Map<string, RigMatrix>();
  const offset = pose.offset ?? [0, 0];
  const place = (piece: RigPiece, seen: readonly string[]): RigMatrix => {
    const done = placed.get(piece.id);
    if (done !== undefined) return done;
    if (seen.includes(piece.id)) throw new SketchUsageError({ detail: `poseRig: the parents of "${piece.id}" form a cycle` });
    const parentId = piece.parent;
    let base: RigMatrix = [1, 0, 0, 1, offset[0], offset[1]];
    if (parentId !== null) {
      const parent = byId.get(parentId);
      if (parent === undefined) throw new SketchUsageError({ detail: `poseRig: "${piece.id}" names a parent "${parentId}" that is not in the rig` });
      base = place(parent, [...seen, piece.id]);
    }
    const m = compose(base, turnAbout(piece.pivot, angleOf(pose, piece.id)));
    placed.set(piece.id, m);
    return m;
  };
  return rig.map((piece) => ({ piece, matrix: place(piece, []) }));
}

/**
 * Where point `p` of a piece, in source pixels, lands once posed: give it the
 * piece's `matrix` from `poseRig`. Use it to hang something on a moving piece
 * (a lantern from a hand) or to root a limb drawn in code at a hip.
 */
export function rigPoint(...args: [matrix: RigMatrix, p: Vec2]): Vec2 {
  const [m, [x, y]] = args;
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** A pose's angle for a piece, 0 when it has none (only its own entries: a piece named `constructor` is not inherited). */
const angleOf = (pose: RigPose, id: string): number => {
  const angles = pose.angles;
  const a = angles !== undefined && Object.hasOwn(angles, id) ? angles[id] : undefined;
  return typeof a === "number" ? a : 0;
};

/** The angle between `a` and `b`, `t` of the way, going the shorter way round. */
const blendAngle = (...args: [a: number, b: number, t: number]): number => {
  const [a, b, t] = args;
  const d = (b - a) % 360;
  return a + (d > 180 ? d - 360 : d < -180 ? d + 360 : d) * t;
};

/** The pose `t` of the way from `a` to `b` (0 gives `a`, 1 gives `b`): each angle the shorter way round, the offset in a straight line. An angle missing from one pose counts as 0. */
export function blendPose(...args: [a: RigPose, b: RigPose, t: number]): RigPose {
  const [a, b, t] = args;
  const ids = new Set([...Object.keys(a.angles ?? {}), ...Object.keys(b.angles ?? {})]);
  // built from entries, so every id (even `__proto__`) is an own property
  const angles: Record<string, number> = Object.fromEntries([...ids].map((id) => [id, blendAngle(angleOf(a, id), angleOf(b, id), t)]));
  const oa = a.offset ?? [0, 0], ob = b.offset ?? [0, 0];
  return { angles, offset: [oa[0] + (ob[0] - oa[0]) * t, oa[1] + (ob[1] - oa[1]) * t] };
}
