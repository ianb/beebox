// Continuous steering and contact for an upright, human-sized walker.
// Heading zero faces +z. All angles in radians, positions in meters.
import { SketchUsageError } from "./errors.js";
import { mapJoints, blendBody, type Body, type Joint, type Point3, type Side } from "./body.js";
import { clamp, lerp as mix, mod } from "./motion/math.js";

const { sin, cos, abs, min, max, atan2, hypot, PI } = Math;
const angle = (a: number) => atan2(sin(a), cos(a));

/** One phase-aligned loop, local [left, up, forward] in millimeters.
 * Phase zero starts left support. Omit the repeated final frame. */
export type WalkCycle = Readonly<Record<Joint, readonly Point3[]>>;

export function sampleCycle(clip: WalkCycle, phase: number): Body {
  return mapJoints<Point3>(k => {
    const track = clip[k];
    const index = mod(phase, 1) * track.length;
    const i = Math.floor(index), t = index - i;
    const a = track[i % track.length], b = track[(i + 1) % track.length];
    if (!a || !b) throw new SketchUsageError({ detail: "Empty walk track: " + k });
    return [mix(a[0], b[0], t) / 1000, mix(a[1], b[1], t) / 1000, mix(a[2], b[2], t) / 1000];
  });
}

interface Position { readonly x: number; readonly z: number }
interface Foot extends Position { readonly heading: number; readonly lift: number }
export interface Walker extends Position {
  readonly yaw: number;
  readonly speed: number;
  readonly turn: number;
  readonly lead: number;
  readonly phase: number;
  readonly motion: number;
  readonly reverse: number;
  readonly target: Position | null;
  readonly feet: Readonly<Record<Side, Foot>>;
}
export interface Steering {
  readonly drive: number;
  readonly steer: number;
  readonly dt: number;
  readonly bounds?: (point: Position) => Position;
}

export function walker(position: Position & { yaw: number }): Walker {
  const { x, z, yaw } = position;
  const foot = (side: number) => ({
    x: x - cos(yaw) * 0.117 * side, z: z + sin(yaw) * 0.117 * side, heading: yaw, lift: 0,
  });
  return { x, z, yaw, speed: 0, turn: 0, lead: 0, phase: 0, motion: 0, reverse: 0,
    target: null, feet: { l: foot(1), r: foot(-1) } };
}

/** Advance one fixed step. Manual steering cancels a pending destination. */
export function advanceWalker(prev: Walker, input: Steering): Walker {
  const { dt } = input;
  const s = { ...prev, feet: { l: { ...prev.feet.l }, r: { ...prev.feet.r } } };
  let drive = clamp(input.drive, -1, 1),
    steer = clamp(input.steer, -1, 1);
  if (drive || steer) s.target = null;
  if (s.target) {
    const dx = s.target.x - s.x,
      dz = s.target.z - s.z;
    const error = angle(atan2(dx, dz) - s.yaw);
    if (hypot(dx, dz) < 0.085) s.target = null;
    else {
      steer = clamp(error * 2.1, -1, 1);
      drive = clamp(hypot(dx, dz) * 1.45, 0, 1) * max(0, cos(error)) ** 3;
    }
  }
  const smooth = (rate: number) => 1 - Math.exp(-rate * dt);
  s.turn = mix(s.turn, steer * 2.65, smooth(13));
  s.lead = mix(s.lead, steer * 0.46, smooth(10));
  s.yaw = angle(s.yaw + s.turn * dt);
  s.speed = mix(s.speed, drive * (drive < 0 ? 0.84 : 1.04), smooth(drive ? 8 : 13));
  // Shorten the stride in a tight bend. A pivot still lifts alternate feet.
  const distance = s.speed * dt * (1 - (0.31 * abs(s.turn)) / 2.65);
  const oldX = s.x,
    oldZ = s.z;
  const next = { x: s.x + sin(s.yaw) * distance, z: s.z + cos(s.yaw) * distance };
  const position = input.bounds?.(next) ?? next;
  s.x = position.x;
  s.z = position.z;
  const rate = hypot(s.x - oldX, s.z - oldZ) / max(dt, 0.00001);
  s.reverse = mix(s.reverse, s.speed < -0.03 ? 1 : 0, smooth(11));
  const walking = min(1, rate / mix(1.04, 0.84, s.reverse));
  const pivot = min(1, abs(s.turn) / 2.65);
  s.motion = mix(s.motion, walking, smooth(16));
  const cadence = max(walking * 0.79, pivot * 0.98);
  s.phase = (s.phase + dt * cadence) % 1;
  // Feet take short steps around the support side while pivoting.
  for (const [name, side] of [
    ["l", 1],
    ["r", -1],
  ] as const) {
    const phase = (s.phase + (side < 0 ? 0.5 : 0)) % 1;
    const lateral = 0.117 * side;
    const reach = mix(0.31, -0.26, s.reverse) * s.motion;
    const along = reach * (1 - 4 * min(phase, 1 - phase));
    let x = s.x - cos(s.yaw) * lateral + sin(s.yaw) * along;
    let z = s.z + sin(s.yaw) * lateral + cos(s.yaw) * along;
    let heading = s.yaw;
    // Aim the late swing at the midpoint of the upcoming stance. Integrate
    // the steering arc so the outside leg lands farther ahead on a bend.
    if (phase > 0.73 && cadence > 0.1 && dt > 0) {
      const seconds = (1.25 - phase) / cadence;
      const half = s.turn * seconds / 2;
      const chord = distance / dt * seconds * (abs(half) < 1e-6 ? 1 : sin(half) / half);
      const t = clamp((phase - 0.73) / 0.26);
      const w = t * t * (3 - 2 * t) * s.motion;
      const mid = s.yaw + half + s.turn * dt / 2;
      const aim = s.yaw + 2 * half;
      x = mix(x, s.x + sin(mid) * chord - cos(aim) * lateral, w);
      z = mix(z, s.z + cos(mid) * chord + sin(aim) * lateral, w);
      heading += 2 * half * w;
    }
    const foot = s.feet[name];
    const airborne = phase > 0.5 ? sin((phase - 0.5) * 2 * PI) : 0;
    // Hold a world-space anchor through stance. Ease out of that
    // constraint when stopping, reversing or nearing full extension.
    const moving = max(walking, pivot);
    const unlocked = clamp((0.76 - moving) / 0.5, 0, 1);
    const extension = clamp((hypot(foot.x - s.x, foot.z - s.z) - 0.405) / 0.11, 0, 1);
    const swing = phase > 0.5 ? min(1, (phase - 0.5) * 9) : 0;
    const weight = smooth(45 * max(swing, unlocked, extension));
    foot.x = mix(foot.x, x, weight);
    foot.z = mix(foot.z, z, weight);
    foot.heading += angle(heading - foot.heading) * weight;
    foot.lift = airborne * pivot * 0.085;
  }
  return s;
}

/** Place a local performance in the world. Head leads the shoulders into
 * a turn. Keep horizontal foot anchors and use the take for vertical lift. */
export function walkingBody(s: Walker, options: { forward: WalkCycle; reverse: WalkCycle; time: number; alternate?: WalkCycle; weight?: number }): Body {
  let pose = sampleCycle(options.forward, s.phase);
  if (options.alternate && options.weight) {
    pose = blendBody(pose, { pose: sampleCycle(options.alternate, s.phase), weight: options.weight });
  }
  if (s.reverse > 0.0001) pose = blendBody(pose, { pose: sampleCycle(options.reverse, s.phase), weight: s.reverse });
  const out = { ...pose };
  function local([x, y, z]: Point3, yaw: number): Point3 {
    return [s.x - cos(yaw) * x + sin(yaw) * z, y, s.z + sin(yaw) * x + cos(yaw) * z];
  }
  const breath = 0.006 * sin(options.time * 2.8);
  const chest = s.yaw + s.lead * 0.36;
  for (const k of ["root", "neck", "head"] as const) {
    const [x, y, z] = pose[k];
    out[k] = local([x * s.motion, y + (k === "root" ? 0 : breath), z * s.motion], chest);
  }
  const gaze = atan2(pose.face[0] - pose.head[0], pose.face[2] - pose.head[2]);
  const yaw = s.yaw + s.lead - gaze * s.motion;
  out.face = [out.head[0] + 0.12 * sin(yaw), out.head[1] + pose.face[1] - pose.head[1], out.head[2] + 0.12 * cos(yaw)];
  const rest = { Hip: 0.11, Knee: 0.116, Shoulder: 0.195, Elbow: 0.247, Wrist: 0.254 };
  for (const k of ["l", "r"] as const) {
    const foot = s.feet[k];
    for (const name of ["Hip", "Knee", "Shoulder", "Elbow", "Wrist"] as const) {
      const key = `${k}${name}` as const;
      const [x, y, z] = pose[key];
      const arm = name !== "Hip" && name !== "Knee";
      out[key] = local([
        mix(k === "l" ? rest[name] : -rest[name], x, s.motion),
        y + (arm ? breath : 0),
        mix(name === "Knee" ? 0.045 : 0, z, s.motion),
      ], arm ? chest : s.yaw);
    }
    const ankle = pose[`${k}Ankle`];
    const height = 0.113 + max(foot.lift, s.motion * max(0, ankle[1] - 0.134));
    out[`${k}Ankle`] = [foot.x, height, foot.z];
    out[`${k}Toe`] = [
      foot.x + 0.24 * sin(foot.heading),
      0.01 + foot.lift + s.motion * max(0, pose[`${k}Toe`][1] - 0.027),
      foot.z + 0.24 * cos(foot.heading),
    ];
  }
  return out;
}

/** Map elapsed seconds onto the two equal support intervals of a baked
 * cycle, retaining the take's unequal step durations. */
export function stridePhase(seconds: number, timing: {seconds: number; split: number}): number {
  const split = timing.split;
  if (!(timing.seconds > 0 && split > 0 && split < 1)) {
    throw new SketchUsageError({detail: "A stride needs a positive duration and a split between zero and one."});
  }
  const t = mod(seconds / timing.seconds, 1);
  return t < split ? 0.5 * t / split : 0.5 + 0.5 * (t - split) / (1 - split);
}
