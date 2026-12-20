// A pose is just positions. A recorded step, an authored pose and a reach
// can all use the same projection without choosing an illustration style.
import { clamp, lerp } from "./motion/math.js";
import type { Vec2 } from "./tea.js";

export type Point3 = readonly [x: number, y: number, z: number];
export type Side = "l" | "r";
export type Joint = "root" | "neck" | "head" | "face" | `${Side}${"Hip" | "Knee" | "Ankle" | "Toe" | "Shoulder" | "Elbow" | "Wrist"}`;
export function mapJoints<T>(f: (joint: Joint) => T): Record<Joint, T> {
  return {
    root: f("root"), neck: f("neck"), head: f("head"), face: f("face"),
    lShoulder: f("lShoulder"), lElbow: f("lElbow"), lWrist: f("lWrist"),
    rShoulder: f("rShoulder"), rElbow: f("rElbow"), rWrist: f("rWrist"),
    lHip: f("lHip"), lKnee: f("lKnee"), lAnkle: f("lAnkle"), lToe: f("lToe"),
    rHip: f("rHip"), rKnee: f("rKnee"), rAnkle: f("rAnkle"), rToe: f("rToe"),
  };
}

export type Body = Readonly<Record<Joint, Point3>>;
export interface Camera {
  readonly center: number;
  readonly horizon: number;
  readonly focal: number;
  readonly eye: number;
}
export interface ProjectedBody {
  readonly points: Readonly<Record<Joint, Vec2>>;
  readonly depth: Readonly<Record<Joint, number>>;
  readonly origin: Vec2;
  readonly scale: number;
  /** Signed radians from facing the viewer. Positive looks to screen right. */
  readonly face: number;
  readonly torso: number;
  readonly nearArm: Side;
  readonly nearLeg: Side;
}

/** World axes are right, up and away. Positive depth in front of the camera. */
export function projectPoint(camera: Camera, [x, y, z]: Point3): Vec2 {
  return [camera.center + camera.focal * x / z, camera.horizon + camera.focal * (camera.eye - y) / z];
}

/** Invert a click on the ground. The caller supplies a playable depth range. */
export function floorPoint(camera: Camera, options: { point: Vec2; near: number; far: number }) {
  const [x, y] = options.point;
  const z = y <= camera.horizon ? options.far : clamp(camera.focal * camera.eye / (y - camera.horizon), options.near, options.far);
  return { x: (x - camera.center) * z / camera.focal, z };
}

/** Local drawing coordinates at a chosen number of drawing units per meter. */
export function projectBody(pose: Body, view: { camera: Camera; ground: Point3; units?: number }): ProjectedBody {
  const { camera, ground, units = 1 } = view;
  const origin = projectPoint(camera, ground);
  const scale = camera.focal / ground[2] / units;
  const depth = mapJoints(key => pose[key][2]);
  const points = mapJoints<Vec2>(key => {
    const [x, y] = projectPoint(camera, pose[key]);
    return [(x - origin[0]) / scale, (y - origin[1]) / scale];
  });
  const [fx, , fz] = sub(pose.face, pose.head);
  const [sx, , sz] = sub(pose.lShoulder, pose.rShoulder);
  return {
    points, depth, origin, scale,
    face: Math.atan2(fx, -fz),
    torso: Math.atan2(sz, sx),
    nearArm: depth.lShoulder < depth.rShoulder ? "l" : "r",
    nearLeg: depth.lHip < depth.rHip ? "l" : "r",
  };
}

function sub(a: Point3, b: Point3): Point3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function along(...[a, v, n]: [Point3, Point3, number]): Point3 {
  return [a[0] + n * v[0], a[1] + n * v[1], a[2] + n * v[2]];
}
function unit(v: Point3): Point3 {
  return along([0, 0, 0], v, 1 / Math.hypot(...v));
}

/** Blend only named joints, e.g. an arm gesture over a walk. */
export function blendBody(pose: Body, layer: { pose: Partial<Body>; weight: number }): Body {
  const t = clamp(layer.weight);
  return mapJoints<Point3>(k => {
    const p = pose[k], q = layer.pose[k];
    return q ? [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)] : p;
  });
}

/** Solve an arm or leg in the plane through the bend guide. Both links
 * keep their lengths even if the target lies outside the reachable shell. */
export function reach(start: Point3, goal: { target: Point3; guide: Point3; lengths: readonly [number, number] }) {
  const [a, b] = goal.lengths;
  const v = sub(goal.target, start);
  const distance = Math.hypot(...v);
  const axis: Point3 = distance > 0 ? unit(v) : [0, -1, 0];
  const d = clamp(distance, Math.abs(a - b), a + b);
  const alongAxis = d === 0 ? 0 : (d * d + a * a - b * b) / (2 * d);
  const perpendicular = (p: Point3) => along(p, axis, -(p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2]));
  let bend = perpendicular(sub(goal.guide, start));
  if (Math.hypot(...bend) < 1e-8) bend = perpendicular(Math.abs(axis[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]);
  return {
    joint: along(along(start, axis, alongAxis), unit(bend), Math.sqrt(Math.max(0, a * a - alongAxis * alongAxis))),
    end: along(start, axis, d),
  };
}

export type BodyRegion = "torso" | "head" | "arms" | "legs";
export type BodyWeights = Partial<Record<BodyRegion, number>>;

/** Rebuild in parent order. Mix directions and lengths separately so a
 * bent limb doesn't shrink in the middle of a transition. */
export function composeBody(base: Body, options: {
  pose?: Body; weight?: number; weights?: BodyWeights; proportions?: BodyWeights;
}): Body {
  const { pose = base, weight = 1, weights = {}, proportions = {} } = options;
  const amount = (group: BodyRegion) => clamp(weights[group] ?? weight);
  const out = { ...base };
  out.root = along(base.root, sub(pose.root, base.root), amount("legs"));
  function bone(...[parent, child, group]: [Joint, Joint, BodyRegion]) {
    const t = amount(group);
    const a = sub(base[child], base[parent]), b = sub(pose[child], pose[parent]);
    const length = lerp(Math.hypot(...a), Math.hypot(...b), t) * Math.max(0, proportions[group] ?? 1);
    const v = along(a, sub(b,a), t);
    const direction = Math.hypot(...v) > 1e-9 ? v : Math.hypot(...a) ? a : b;
    out[child] = length ? along(out[parent], unit(direction), length) : out[parent];
  }
  bone("root", "neck", "torso");
  bone("neck", "head", "head");
  bone("head", "face", "head");
  for (const side of ["l","r"] as const) {
    bone("neck", `${side}Shoulder`, "torso");
    bone(`${side}Shoulder`, `${side}Elbow`, "arms");
    bone(`${side}Elbow`, `${side}Wrist`, "arms");
    bone("root", `${side}Hip`, "legs");
    bone(`${side}Hip`, `${side}Knee`, "legs");
    bone(`${side}Knee`, `${side}Ankle`, "legs");
    bone(`${side}Ankle`, `${side}Toe`, "legs");
  }
  return out;
}

/** Place one hand or foot after composing a pose. Translate toes with
 * the ankle. The closest reachable point wins over stretching a link. */
export function pinLimb(pose: Body, goal: {
  side: Side; limb: "arm" | "leg"; target: Point3; guide?: Point3;
}): Body {
  const {side, target, guide} = goal;
  const arm = goal.limb === "arm";
  const start = pose[`${side}${arm ? "Shoulder" : "Hip"}`];
  const mid = arm ? `${side}Elbow` as const : `${side}Knee` as const;
  const end = arm ? `${side}Wrist` as const : `${side}Ankle` as const;
  const result = reach(start, {target, guide: guide ?? pose[mid],
    lengths: [Math.hypot(...sub(pose[mid],start)), Math.hypot(...sub(pose[end],pose[mid]))]});
  const out = {...pose, [mid]: result.joint, [end]: result.end};
  if (!arm) out[`${side}Toe`] = along(pose[`${side}Toe`],sub(result.end,pose[end]),1);
  return out;
}
