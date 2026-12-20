/**
 * Pure geometry helpers for figures.
 * @see docs/helpers.md
 */
export { angle, arcPoint, box, dist, lerpPoint, polar, ring, traceGuide, twoBone, wobble } from "../core/geometry.js";
export { add, cross, dot, length, normalize, project, reflect, rotate, scale, sub } from "../core/vector.js";
export { inCircle, inEllipse, inPath, inPolygon, inRect, inRoundRect, onStroke, rectOverlap, rectUnion, segmentIntersection } from "../core/point-tests.js";
export type { Rect } from "../core/point-tests.js";
export { fitCurve, type FitCurveOptions } from "../core/fit-curve.js";
export { attachments, blendPose, poseRig, rigPoint, type RigMatrix, type RigPiece, type RigPose } from "../core/rig.js";
export { coverRows, fabricPoint, type FabricRow, type FabricGrid } from "../core/fabric.js";
export { chainPanels, coverChain, type CoverChainOptions, type Section } from "../core/containment.js";
