/**
 * ScanVision — the photo-analysis backend behind `bbx scan-import`'s photo
 * flow, as a service interface with a real implementation and a fake.
 *
 * The real backend is Claude Sonnet via the Claude Agent SDK
 * (`scan-vision-claude/core.ts`) — zero extra setup beyond the Claude auth the
 * reactor already requires.
 * Design + measured evidence: `plan:scan-vision-claude`.
 *
 * Implementations enforce the batch-alignment post-condition
 * (`assertBatchAlignment`) before returning, so a schema-valid-but-wrong
 * response can never misattach analyses to the wrong pages downstream.
 */

import type { BatchUsage, RawScanAnalysis } from "../core/describe-images/analysis.js";

export interface ScanVisionAnalyzeArgs {
  imagePaths: string[];
  boxholderContext: string | null;
  /** Last-resort retry of a single page. Claude re-runs unchanged (a fresh
   *  sample is the only lever left). */
  lastResort?: boolean | undefined;
}

export interface ScanVisionResult {
  /** Batch-relative analyses, exactly one per input page (post-conditioned). */
  analyses: RawScanAnalysis[];
  usage: BatchUsage | null;
  /** Dollars, when the backend reports it. */
  costUsd: number | null;
}

/**
 * How the batch runner should react to a failed `analyzeBatch` call:
 * - `transient` — backoff and re-attempt the same batch (capacity/rate blip);
 * - `split` — re-run as smaller overlapping batches (content-shaped failure);
 * - `batch` — give up on this batch; its pages become flagged placeholders;
 * - `fatal` — the provider/config is broken, not the page: abort the run.
 */
export type ScanVisionRetry = "transient" | "split" | "batch" | "fatal";

/**
 * Thrown by `analyzeBatch`. Carries the failed attempt's usage/cost so the
 * runner's accounting includes retried and failed calls, not just successes.
 */
export class ScanVisionBatchError extends Error {
  readonly retry: ScanVisionRetry;
  readonly usage: BatchUsage | null;
  readonly costUsd: number | null;

  constructor(
    message: string,
    {
      retry,
      usage,
      costUsd,
      cause,
    }: { retry: ScanVisionRetry; usage?: BatchUsage | null; costUsd?: number | null; cause?: unknown }
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "ScanVisionBatchError";
    this.retry = retry;
    this.usage = usage ?? null;
    this.costUsd = costUsd ?? null;
  }
}

export interface ScanVisionService {
  readonly backend: "claude" | "fake";
  /** Pages per model call the batch planner should use (>= 2, so a photo and
   *  its back can be paired within one call). */
  readonly batchSize: number;
  analyzeBatch(args: ScanVisionAnalyzeArgs): Promise<ScanVisionResult>;
}

// ─── Fake ────────────────────────────────────────────────────────────────────

/** A plausible default page: even pages are photos paired with the following
 *  back; odd pages are backs paired with the preceding photo. */
function fakeAnalysis(index: number, imageCount: number): RawScanAnalysis {
  const isPhoto = index % 2 === 0;
  const partner = isPhoto ? (index + 1 < imageCount ? index + 1 : null) : index - 1;
  return {
    index,
    kind: isPhoto ? "photo" : "back",
    paired_with_index: partner,
    description: isPhoto ? `Fake photo ${index}` : "",
    title: isPhoto ? `Fake_Photo_${index}` : "",
    rotation: 0,
    subject_bbox: null,
    has_text: !isPhoto,
    text_blocks: isPhoto ? [] : [{ source: "back", text: `Fake back caption ${index}` }],
    date_hint: null,
    flag_for_review: false,
    flag_reason: null,
  };
}

/** The failure the fake injects when scripted to fail. */
class FakeScanVisionFailureError extends ScanVisionBatchError {
  constructor({ retry, usage }: { retry: ScanVisionRetry; usage: BatchUsage }) {
    super("fake scan-vision failure (scripted)", { retry, usage, costUsd: 0.01 });
    this.name = "FakeScanVisionFailureError";
  }
}

export interface FakeScanVisionOptions {
  /** Replace whole analyses per call: given the batch's paths, return the
   *  batch-relative analyses. Defaults to the photo/back alternation above. */
  analyze?: (imagePaths: string[]) => RawScanAnalysis[];
  /** Fail the first N calls with `failRetry` before succeeding. */
  failTimes?: number;
  /** Retry classification for injected failures. */
  failRetry?: ScanVisionRetry;
  /** When set, EVERY call fails with this classification. */
  alwaysFailRetry?: ScanVisionRetry;
}

export interface FakeScanVisionService extends ScanVisionService {
  calls: Array<{ imagePaths: string[]; boxholderContext: string | null; lastResort: boolean }>;
  describe(): string;
}

export function createFakeScanVision(options?: FakeScanVisionOptions): FakeScanVisionService {
  const opts = options ?? {};
  let failuresLeft = opts.failTimes ?? 0;
  const calls: FakeScanVisionService["calls"] = [];
  return {
    backend: "fake",
    batchSize: 3,
    calls,
    async analyzeBatch(args): Promise<ScanVisionResult> {
      calls.push({
        imagePaths: [...args.imagePaths],
        boxholderContext: args.boxholderContext,
        lastResort: args.lastResort ?? false,
      });
      const usage: BatchUsage = { prompt: 100 * args.imagePaths.length, output: 50, thinking: 0 };
      if (opts.alwaysFailRetry !== undefined) {
        throw new FakeScanVisionFailureError({ retry: opts.alwaysFailRetry, usage });
      }
      if (failuresLeft > 0) {
        failuresLeft--;
        throw new FakeScanVisionFailureError({ retry: opts.failRetry ?? "transient", usage });
      }
      const analyses = opts.analyze
        ? opts.analyze(args.imagePaths)
        : args.imagePaths.map((_, i) => fakeAnalysis(i, args.imagePaths.length));
      return { analyses, usage, costUsd: 0.05 };
    },
    describe(): string {
      const lines = [`scan-vision fake, ${calls.length} call(s)`];
      for (const call of calls) {
        const names = call.imagePaths.map((p) => p.split("/").at(-1)).join(", ");
        lines.push(
          `  [${names}] context=${call.boxholderContext === null ? "-" : "yes"}${call.lastResort ? " lastResort" : ""}`
        );
      }
      return lines.join("\n");
    },
  };
}
