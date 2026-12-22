// The scene the browser runtime hit-tests a pointer message against
// (plan:dapple-layout-text-hits.subplan, Track B), the same as headless:
// for a message at tick N, the scene of the state at the end of tick N−1;
// the initial draw at tick 0. The last draw's scene counts when it was drawn from that
// state, so a still figure keeps its constructor's draw. Otherwise (a paused
// draw shows a newer state; several ticks ran before one draw) the state is
// recorded again, once, without being shown. A wheel or pinch message finds
// its hit only when something reads `target` or `targets` (`lazyAt`): the
// walk of the scene of the state when the message was made, so the answer is
// the one an immediate hit test gives.
import type { Vec2 } from "../../core/paint.js";
import type { ParamsDecl, ParamValues } from "../../core/tea.js";
import { hitTest } from "../../scene/hit/walk.js";
import type { Hit } from "../../scene/hit/walk.js";
import type { Scene } from "../../scene/nodes.js";
import { probe, timed } from "../perf-probe.js";

/** The state a scene is drawn from. Both are replaced, never changed, so states compare by reference. */
export interface DrawState {
  readonly model: unknown;
  readonly params: ParamValues<ParamsDecl>;
}

type StateScene = DrawState & { readonly scene: Scene };

const NO_HIT: Hit = { target: undefined, targets: [] };

export class HitScenes {
  readonly #record: (state: DrawState) => Scene;
  #end: DrawState | undefined;
  #drawn: StateScene | undefined;
  #again: StateScene | undefined;

  /** `record` draws a state's scene without showing it. */
  constructor(record: (state: DrawState) => Scene) {
    this.#record = record;
  }

  /** A tick ended in this state; messages of the next tick hit its scene. */
  tickEnded(state: DrawState): void {
    this.#end = state;
  }

  /** A `draw` recorded this scene of this state. */
  drew(drawn: StateScene): void {
    this.#drawn = drawn;
  }

  /** Discard the old run before committing the initial state. */
  restart(): void {
    this.#end = undefined;
    this.#again = undefined;
  }

  /** The scene pointer messages hit now (recorded again when the shown one is of another state), for a scripted `target`. */
  scene(): Scene | undefined {
    const end = this.#end;
    if (end === undefined) return undefined;
    return this.#drawn !== undefined && same(this.#drawn, end) ? this.#drawn.scene : this.#again_(end);
  }

  /** The named drawings under `point` in the image on screen, which while paused can show a newer state than input hits. */
  shownAt(point: Vec2): Hit {
    return this.#drawn === undefined ? NO_HIT : hitTest(this.#drawn.scene, point);
  }

  /** The named drawings under `point` (canvas pixels). */
  at(point: Vec2): Hit {
    return this.lazyAt(point)();
  }

  /**
   * The named drawings under `point` in the scene of the state now, walked on the first call and kept. The scene is
   * taken now (recorded again now when the shown one is not of this state), so a later read walks the same scene
   * with nothing recorded, whenever it comes; once walked, the scene is let go.
   */
  lazyAt(point: Vec2): () => Hit {
    const end = this.#end;
    if (end === undefined) return () => NO_HIT;
    let scene: Scene | undefined = this.#drawn !== undefined && same(this.#drawn, end) ? this.#drawn.scene : this.#again_(end);
    let hit: Hit | undefined;
    return () => {
      if (hit !== undefined || scene === undefined) return hit ?? NO_HIT;
      const walked = scene;
      hit = probe === undefined ? hitTest(walked, point) : probe.time("hit.test", () => hitTest(walked, point));
      scene = undefined;
      return hit;
    };
  }

  /** `end` recorded again without being shown, once per state. */
  #again_(end: DrawState): Scene {
    const again = this.#again !== undefined && same(this.#again, end) ? this.#again : { ...end, scene: timed("hit.record", () => this.#record(end)) };
    this.#again = again;
    return again.scene;
  }
}

const same = (d: DrawState, end: DrawState): boolean => d.model === end.model && d.params === end.params;

/** `msg` with `target` and `targets` read from `hit` when first read (enumerable, so a spread or JSON sees them). */
export function withHit<M extends object>(msg: M, hit: () => Hit): M {
  for (const key of ["target", "targets"] as const) Object.defineProperty(msg, key, { get: () => hit()[key], enumerable: true, configurable: true });
  return msg;
}

/** `entry` with `msg`'s `targets`, kept unread when `msg`'s are (a wheel or pinch message). */
export function carryTargets<E extends object>(entry: E, msg: { targets: readonly string[] }): E & { targets: readonly string[] } {
  const own = Object.getOwnPropertyDescriptor(msg, "targets");
  if (own?.get === undefined) return { ...entry, targets: msg.targets };
  const out: E & { targets: readonly string[] } = { ...entry, targets: [] };
  Object.defineProperty(out, "targets", { get: own.get, enumerable: true, configurable: true });
  return out;
}
