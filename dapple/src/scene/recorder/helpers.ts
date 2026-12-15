// Pure helpers on DrawTools, which compute values and record nothing: curve
// paths, tubes, offsets, gradients, tweens, easing and `toCanvas`, as today's DrawTools has them.
// Below them, the members the scene API removed (removed.ts).
import { curveCommands } from "../../core/contours.js";
import { ease, tween, tweenPoint } from "../../core/ease.js";
import type { EaseName, Keyframe } from "../../core/ease.js";
import { linearGradient, radialGradient } from "../../core/paint.js";
import type { ColorStop, LinearGradient, PathCommand, Vec2 } from "../../core/paint.js";
import { offsetPoints, tubePath } from "../../core/shapes.js";
import type { TubeOptions } from "../../core/shapes.js";
import { SketchUsageError } from "../../core/errors.js";
import type { GroupOptions } from "../../core/tea.js";
import { IDENTITY, apply, matrixOf, mul } from "../mat.js";
import { checkGroupTransform } from "./checks.js";
import { checkHitPad } from "./options.js";
import { RemovedCalls } from "./removed.js";

export class PureHelpers extends RemovedCalls {
  curvePath(points: readonly Vec2[], closed?: boolean): PathCommand[] {
    return curveCommands(points, closed ?? false);
  }
  tube(points: readonly Vec2[], options: TubeOptions): PathCommand[] {
    return tubePath(points, options);
  }
  offset(points: readonly Vec2[], distance: number): Vec2[] {
    return offsetPoints(points, distance);
  }
  linearGradient(...args: [number, number, number, number, readonly ColorStop[]]): LinearGradient {
    return linearGradient(...args);
  }
  readonly radialGradient = radialGradient;
  tween(...args: [readonly Keyframe<number>[], number, EaseName?]): number {
    return tween(...args);
  }
  tweenPoint(...args: [readonly Keyframe<readonly number[]>[], number, EaseName?]): number[] {
    return tweenPoint(...args);
  }
  ease(name: EaseName, u: number): number {
    return ease(name, u);
  }
  /** `point` under each container's transform, innermost first, as the walk composes them. */
  toCanvas(point: Vec2, containers: readonly GroupOptions[]): Vec2 {
    if (!Array.isArray(containers)) throw new SketchUsageError({ detail: "toCanvas(point, containers): list the group options the point is inside, outermost first, e.g. d.toCanvas([0, 33], [{ translate: [x, y] }, { rotate: a }])" });
    let matrix = IDENTITY;
    for (const options of containers) {
      checkGroupTransform(options);
      checkHitPad(options.hitPad, "group");
      matrix = mul(matrix, matrixOf(options));
    }
    return apply(matrix, point);
  }
}
