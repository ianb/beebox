/**
 * Run figures, parse scripted inputs and read transcripts in Node. Rendering requires a GPU adapter.
 * @see USING.md#run
 */
export type { Snapshot, RunResult } from "../headless/recorder/tick-recorder.js";
export type { RunMeta, TranscriptEntry } from "../headless/transcript.js";
export { renderTranscript } from "../headless/transcript.js";

/** TEA runs. @see USING.md */
export { teaRun } from "../headless/tea-runtime/runner.js";
export type { TeaRunOptions } from "../headless/tea-runtime/runner.js";
export { toTeaModule } from "../headless/tea-load.js";
export type { LoadedTeaModule } from "../headless/tea-load.js";
export { parseTeaInputs, bucketTeaByTick } from "../headless/tea-inputs.js";
export { parseTeaScript, runToday } from "../headless/inputs-file.js";
export type { TeaScript } from "../headless/inputs-file.js";
export { undeclaredKeyInputs } from "../headless/keys-decl.js";
export type { TeaScriptInput, ScriptEntry, SequenceStep } from "../headless/tea-inputs.js";
export { TeaUtil } from "../headless/tea-util.js";
export type { UtilText } from "../headless/tea-util.js";
export { NoGpuAdapterError } from "../scene/errors.js";
/** A figure's size for its starting params: its `size` export, or that export called with them. @see docs/contract.md */
export { DEFAULT_SIZE, defaultParams, figureSize, type FigureSize, type SizeExport } from "../core/figure-size.js";

/** The figure contract check (`cli run`, `examples check`). @see USING.md */
export { checkSketchTypes, formatSketchTypeError } from "../headless/sketch-types.js";
export type { SketchTypeError } from "../headless/sketch-types.js";

/** Examples check (`cli examples check`). @see USING.md */
export { checkExamples } from "../headless/examples-check.js";
export type { ExampleCheckEntry, ExampleCheckResult } from "../headless/examples-check.js";

/** Experimental: tick diff views (`cli diff`). @see USING.md */
export { diffStats, statsLine, writeDiff } from "../headless/diff.js";
export type { DiffStats } from "../headless/diff.js";

/** Development checkpoints (DAPPLE_CHECKPOINTS, `cli checkpoints`). @see USING.md */
export { CHECKPOINT_ENV, saveCheckpoint } from "../headless/checkpoint/save.js";
export type { CheckpointMeta } from "../headless/checkpoint/save.js";
export { checkpointPage, lineChanges } from "../headless/checkpoint/page.js";
export { momentRun, readManifest, validateManifest, type Manifest, type MomentRecipe } from "../headless/moments.js";
export { momentPlan } from "../headless/moment-plan.js";
export { figureManifest, manifestFacts } from "../headless/manifest.js";
