// Named poses and timed changes between them: a pose is a plain record of
// numbers (angles, lean, squash, how open the eyes are), and a move eases
// from wherever the figure is toward a new pose over a stretch of time. A
// state-driven figure keeps one `PoseState` in its model and starts a move
// in `update` when something happens; a scripted figure lists its moves and
// asks `poseTrack` where it is. Either way `draw` reads a pose; nothing
// here keeps state of its own.
import { type EaseName, ease } from "../ease.js";
import { SketchUsageError } from "../errors.js";

/** An easing for a move: a name, or a curve over 0..1 of your own (one that winds up or overshoots). */
export type PoseEase = EaseName | ((u: number) => number);

/** A pose's values: any record whose fields are all numbers. */
type Numbers<P> = { readonly [K in keyof P]: number };

/**
 * A change of pose that starts at `at` (seconds, frames: the unit of your
 * `t`) and takes `over` (default 0: a cut). `to` names only the values that
 * change; the rest hold. `ease` defaults to `smooth`. A move kept in a model
 * (`poseTo`) takes an ease name, so the model stays plain data; a scripted
 * track (`poseTrack`) may also take a curve of your own.
 */
export interface PoseMove<P extends Numbers<P>, E extends PoseEase = EaseName> {
  readonly at: number;
  readonly to: Partial<P>;
  readonly over?: number;
  readonly ease?: E;
}

/** What a model keeps: the pose the latest move started from, and that move. Plain data. */
export interface PoseState<P extends Numbers<P>> {
  readonly from: P;
  readonly move: PoseMove<P>;
}

function curve(e: PoseEase | undefined, u: number): number {
  const x = Math.min(1, Math.max(0, u));
  if (typeof e === "function") return x >= 1 ? 1 : e(x);
  return ease(e ?? "smooth", x);
}

function checkMove(move: PoseMove<Numbers<object>, PoseEase>, who: string): void {
  const over = move.over ?? 0;
  // -Infinity is a pose held since always: a model's starting state
  if (Number.isNaN(move.at) || move.at === Infinity) throw new SketchUsageError({ detail: `${who}: a move needs a start time \`at\`, a number or -Infinity (got ${move.at})` });
  if (!(over >= 0 && Number.isFinite(over))) throw new SketchUsageError({ detail: `${who}: a move's \`over\` must be a finite duration of 0 or more (got ${over})` });
}

/**
 * The pose `u` of the way from `a` to `b` (0 gives `a`, 1 gives `b`, each
 * exactly; `u` is not clamped, so an eased overshoot overshoots). A value `b`
 * leaves out holds at `a`'s; a value `b` names must be in `a` too. For a blend
 * driven by progress rather than time: a hop's progress, a slider, distance
 * along a path.
 */
export function mixPose<P extends Numbers<P>>(...args: [a: P, b: Partial<P>, u: number]): P {
  const [a, b, u] = args;
  let out: P = a;
  for (const key in b) {
    if (!Object.hasOwn(b, key)) continue;
    const to = b[key];
    if (to === undefined) continue;
    const from: unknown = Object.hasOwn(a, key) ? a[key] : undefined;
    if (typeof from !== "number") throw new SketchUsageError({ detail: `mixPose: the pose moved toward names "${key}", which the pose it starts from has no number for; give every value a start` });
    out = { ...out, [key]: u === 0 ? from : u === 1 ? to : from + (to - from) * u };
  }
  return out;
}

/** The pose `t` into `move` from `from`: `from` before it starts, its target exactly from `at + over` on (so a move at -Infinity is done). */
function sample<P extends Numbers<P>>(...args: [from: P, move: PoseMove<P, PoseEase>, t: number]): P {
  const [from, move, t] = args;
  const over = move.over ?? 0;
  if (t >= move.at + over) return mixPose(from, move.to, 1);
  if (t <= move.at) return mixPose(from, move.to, 0);
  return mixPose(from, move.to, curve(move.ease, (t - move.at) / over));
}

/**
 * The pose at `t`: `s.from` blended toward `s.from` with `s.move.to` laid
 * over it, eased. Before the move starts it is `s.from`; once `over` has
 * passed it is the target exactly, whatever the easing.
 */
export function poseAt<P extends Numbers<P>>(...args: [s: PoseState<P>, t: number]): P {
  const [s, t] = args;
  checkMove(s.move, "poseAt");
  return sample(s.from, s.move, t);
}

/** Whether two poses hold the same values. */
function samePose<P extends Numbers<P>>(...args: [a: P, b: P]): boolean {
  const [a, b] = args;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (Reflect.get(a, key) !== Reflect.get(b, key)) return false;
  }
  return true;
}

/**
 * Start `move` from wherever `s` has the figure at `move.at`: the new state's
 * `from` is that in-between pose, so a move that cuts into an unfinished one
 * carries on from where the figure is, with no jump. A move whose
 * destination (its `to` over the pose at `move.at`) is the one `s` is
 * already heading for leaves `s` as it is, so `update` can ask for the pose
 * its state calls for on every tick and only a change starts a move:
 * `poseTo(m.head, { at: t, to: near ? BOWED : WATCHING, over: 0.8 })`.
 */
export function poseTo<P extends Numbers<P>>(...args: [s: PoseState<P>, move: PoseMove<P>]): PoseState<P> {
  const [s, move] = args;
  checkMove(move, "poseTo");
  const now = poseAt(s, move.at);
  if (samePose(mixPose(now, move.to, 1), mixPose(s.from, s.move.to, 1))) return s;
  return { from: now, move };
}

/**
 * A scripted figure's pose at `t`: from `base`, each of `moves` in turn (in
 * order of `at`), each starting from wherever the one before has got to.
 * Every move applies, even one toward the target already being approached
 * (an authored cut lands). `ease` may be a curve of your own.
 */
export function poseTrack<P extends Numbers<P>>(...args: [base: P, moves: readonly PoseMove<P, PoseEase>[], t: number]): P {
  const [base, moves, t] = args;
  for (const [i, move] of moves.entries()) {
    checkMove(move, "poseTrack");
    const before = moves[i - 1]?.at ?? -Infinity;
    if (move.at < before) throw new SketchUsageError({ detail: `poseTrack: moves must be in order of \`at\` (move ${i} at ${move.at} comes before ${before})` });
  }
  let from = base;
  let current: PoseMove<P, PoseEase> = { at: -Infinity, to: {} };
  for (const move of moves) {
    if (move.at > t) break;
    from = sample(from, current, move.at);
    current = move;
  }
  return sample(from, current, t);
}
