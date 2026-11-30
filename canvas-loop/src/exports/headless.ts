// canvas-loop headless runner (the "./headless" export): everything that renders
// a sketch without a browser — the deterministic fold loop over the scene
// surface (the recorder and the GPU renderer on Dawn), the events-script
// parser, the frame recorder, and the transcript renderer. Depends on
// @napi-rs/canvas (PNG, text measuring), `webgpu`
// and node: builtins; import it only where those are available (the CLI,
// tests, tooling).
// The dependency-light authoring/drawing surface is the package root (".").

export type { CapturedFrame, RunResult } from "../headless/recorder/frame-recorder.js";
export type { RunMeta, TranscriptEntry } from "../headless/transcript.js";
export { renderTranscript } from "../headless/transcript.js";

// ── TEA runs ─────────────────────────────────────────────────────────
export { teaRun } from "../headless/tea-runtime/runner.js";
export type { TeaRunOptions } from "../headless/tea-runtime/runner.js";
export { toTeaModule } from "../headless/tea-load.js";
export type { LoadedTeaModule } from "../headless/tea-load.js";
export { parseTeaEvents, bucketTeaByFrame } from "../headless/tea-events.js";
export { parseTeaScript, runToday } from "../headless/events-file.js";
export type { TeaScript } from "../headless/events-file.js";
export { undeclaredKeyEvents } from "../headless/keys-decl.js";
export type { TeaScriptEvent } from "../headless/tea-events.js";
export { TeaUtil } from "../headless/tea-util.js";
export type { UtilText } from "../headless/tea-util.js";
export { NoGpuAdapterError } from "../scene/errors.js";

// ── Stills builds (plan:canvas-loop-tiles): one opaque image per declared still, and the manifest ──
export { buildStills } from "../headless/stills/build.js";
export { STILL_MANIFEST, readStillManifest, stillTileFile, stillTileFiles } from "../scene/stills/manifest.js";
export type { BuiltStill, StillManifest } from "../scene/stills/manifest.js";

// ── The sketch contract check (`cli run`, `examples check`) ──────────────
export { checkSketchTypes, formatSketchTypeError } from "../headless/sketch-types.js";
export type { SketchTypeError } from "../headless/sketch-types.js";

// ── Examples check (`cli examples check`) ─────────────────────────────
export { checkExamples } from "../headless/examples-check.js";
export type { ExampleCheckEntry, ExampleCheckResult } from "../headless/examples-check.js";

// ── Experimental: frame diff views (`cli diff`) ───────────────────────
export { diffStats, statsLine, writeDiff } from "../headless/diff.js";
export type { DiffStats } from "../headless/diff.js";

// ── Development checkpoints (CANVAS_LOOP_CHECKPOINTS, `cli checkpoints`) ──
export { CHECKPOINT_ENV, saveCheckpoint } from "../headless/checkpoint/save.js";
export type { CheckpointMeta } from "../headless/checkpoint/save.js";
export { checkpointPage, lineChanges } from "../headless/checkpoint/page.js";
