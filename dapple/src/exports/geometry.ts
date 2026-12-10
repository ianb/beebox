// dapple geometry (the "./geometry" export): pure, importable as values
// by sketches (docs/helpers.md).

export { angle, box, dist, lerpPoint, polar, ring, twoBone, wobble } from "../core/geometry.js";
export { add, cross, dot, length, normalize, project, reflect, rotate, scale, sub } from "../core/vector.js";
export { inCircle, inEllipse, inPath, inPolygon, inRect, inRoundRect, onStroke, rectOverlap, rectUnion, segmentIntersection } from "../core/regions.js";
export type { Rect } from "../core/regions.js";
export { fitCurve, type FitCurveOptions } from "../core/fit-curve.js";
export { blendPose, poseRig, rigPoint, type RigMatrix, type RigPiece, type RigPose } from "../core/rig.js";
