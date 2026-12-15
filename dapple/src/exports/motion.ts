/**
 * Pure motion helpers for schedules, loops, waves, walks, springs and easing.
 * @see docs/motion.md
 */
export { TICKS_PER_SECOND } from "../core/motion/clock.js";
export { clamp, hump, lerp, mod, remap, smoothstep } from "../core/motion/math.js";
export { after, envelope, fade, local, progress, series, span, within, type SeriesPart, type Span } from "../core/motion/span.js";
export { cycle, hop, jiggle, wave, zigzag, type Cycle, type WaveShape } from "../core/motion/wave.js";
export { arrival, walk, walkAt, type Stop, type Walk, type WalkPose } from "../core/motion/walk.js";
export { spring, springSettle, springStep, type SpringConfig, type SpringState } from "../core/motion/spring.js";
export { ease, tween, tweenPoint, type EaseName, type Keyframe } from "../core/ease.js";
export { emit, type Emitter, type Particle } from "../core/motion/emit.js";
export { mixPose, poseAt, poseTo, poseTrack, type PoseEase, type PoseMove, type PoseState } from "../core/motion/pose.js";
