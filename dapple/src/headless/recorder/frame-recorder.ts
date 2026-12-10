import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePng, frameFileName, hashPixels } from "./capture.js";
import type { Pixels } from "./capture.js";
import { encodeZoomPng, zoomFileName, zoomLabel } from "./zoom.js";
import type { Zoom } from "./zoom.js";
import { formatArgs } from "../../core/format.js";
import { describeError } from "../../scene/errors.js";
import { sketchFrames } from "../../scene/call-site.js";
import { errorLine, renderTranscript } from "../transcript.js";
import type { RunMeta, TranscriptEntry } from "../transcript.js";
import type { LogLevel, SketchHost } from "../../core/types.js";
import type { Capture } from "../frame-surface.js";

/** The result of a run: where the transcript went and what happened. */
export interface RunResult {
  transcriptPath: string;
  framesRun: number;
  imageCount: number;
  errors: string[];
  /** Cost warnings (the renderer's work over budget); they are in the transcript and `warnLines` too. */
  warnings: string[];
  /** Every `warn` line of the transcript, in order, as `frame N: message`: advisory. */
  warnLines: string[];
  /** Every `error` log line of the transcript (the sketch's `console.error`), in order, as `frame N: message`. */
  errorLines: string[];
  /** One line per `u.warn`/`v.warn` warning: its key, the frames it fired on and how many, and its line (also the last lines of the transcript). */
  warnSummary: string[];
  /** One per captured frame, in order: its snapshot labels and its image file in `outDir`, `unchanged` when it reuses an earlier frame's file. */
  captures: CapturedFrame[];
}

/** A captured frame as `RunResult.captures` lists it: the transcript's image entry without its zooms. */
export interface CapturedFrame {
  frame: number;
  labels: string[];
  file: string;
  unchanged: boolean;
}

/** What the recorder needs from the runner driving it. */
export interface RecorderDeps {
  /** Where the run's files go: emptied before the first one, each frame image written as it is captured. */
  outDir: string;
  frames: number;
  every: number;
  /** Regions to write as enlarged crops beside every captured frame, in canvas pixels. */
  zooms?: readonly Zoom[];
  /** Device pixels per canvas pixel in the captured frames (the scene renderer's `--ratio`); default 1. */
  ratio?: number;
  /** Capture only frames with a snapshot and every `every`-th frame, plus the last frame when the run had no snapshot (`bbx figure run`). */
  snapshotsOnly?: boolean;
}

interface ZoomImage {
  readonly file: string;
  readonly label: string;
}

/**
 * Accumulates the transcript across a frame loop: log lines, param changes,
 * captured/deduped frames, and errors — then writes the transcript to out/.
 * tea-runtime/runner.ts drives it: it asks `shouldCapture`, renders, and hands
 * the pixels to `capture`. Each new frame image (and its zooms) is encoded and
 * written when captured, so no pixels are held past their frame. Capture
 * policy, dedup, and the on-disk format are defined here.
 */
export class FrameRecorder implements SketchHost {
  #deps: RecorderDeps;
  #entries: TranscriptEntry[] = [];
  #imageCount = 0;
  #outReady = false;
  #files = new Map<string, Uint8Array>();
  #lastZooms: readonly ZoomImage[] = [];
  #currentFrame = 0;
  #framesAttempted = 0;
  #frameHadLog = false;
  #frameHadEvent = false;
  #frameHadSnapshot = false;
  #sawSnapshot = false;
  #frameLabels: string[] = [];
  #lastHash: string | undefined;
  #lastFile: string | undefined;
  #errors: string[] = [];
  #costWarnings: string[] = [];
  #sketchWarnings = new Map<string, { key: string; at: string; first: number; last: number; count: number }>();

  constructor(deps: RecorderDeps) {
    this.#deps = deps;
  }

  // ── SketchHost ─────────────────────────────────────────────────────
  /** A log line; `quiet` (what a move inside a mousepath caused) does not make the frame captured. */
  recordLog(entry: { level: LogLevel; message: string; quiet?: boolean }): void {
    this.#entries.push({ kind: "log", frame: this.#currentFrame, level: entry.level, message: entry.message });
    if (entry.quiet !== true) this.#frameHadLog = true;
  }

  /** A `u.warn`/`v.warn` call: the first one for its key and line (any column) is a `warn:` line that does not make the frame captured; every one counts its frame. */
  recordSketchWarning(entry: { key: string; at: string; message: string }): void {
    // One identity, whichever of `u.warn` and `v.warn` raised it: the key and the sketch's file and line (not its column).
    const id = `${entry.key}${entry.at.replace(/:\d+\)$/u, ")")}`;
    const seen = this.#sketchWarnings.get(id);
    if (seen === undefined) {
      this.recordLog({ level: "warn", message: entry.message, quiet: true });
      this.#sketchWarnings.set(id, { key: entry.key, at: entry.at, first: this.#currentFrame, last: this.#currentFrame, count: 1 });
    } else if (seen.last !== this.#currentFrame) {
      seen.last = this.#currentFrame;
      seen.count++;
    }
  }

  /** The warnings the sketch raised, each with the frames it fired on: `prob-sum: frames 12–40, 29 frames (at sketch.ts:12:5)`. */
  sketchWarningSummary(): string[] {
    return [...this.#sketchWarnings.values()].map((w) => {
      const span = w.first === w.last ? `frame ${w.first}` : `frames ${w.first}–${w.last}`;
      return `${w.key}: ${span}, ${w.count} ${w.count === 1 ? "frame" : "frames"}${w.at}`;
    });
  }

  requestSnapshot(label: string | undefined): void {
    this.#frameHadSnapshot = true;
    this.#sawSnapshot = true;
    if (label !== undefined) this.#frameLabels.push(label);
  }

  /** Record an automatic param-change line (`param: speed → 2.5`). */
  recordParam(entry: { name: string; value: number | boolean | string }): void {
    this.#entries.push({ kind: "param", frame: this.#currentFrame, name: entry.name, value: entry.value });
    this.#frameHadLog = true;
  }

  /**
   * Record a scripted-input line with its engagement verdict
   * (`mousedown (297,288) → select-planet`). Counts as frame content, so the
   * frame is captured even if the input drew nothing new; a `quiet` one (a
   * move inside a mousepath) is written without making the frame captured.
   */
  recordInput(entry: { event: string; verdict: string; quiet?: boolean }): void {
    this.#entries.push({ kind: "input", frame: this.#currentFrame, event: entry.event, verdict: entry.verdict });
    if (entry.quiet !== true) this.#frameHadLog = true;
  }

  // ── frame lifecycle ────────────────────────────────────────────────
  beginFrame(frame: number): void {
    this.#currentFrame = frame;
    this.#framesAttempted = frame + 1;
    this.#frameHadLog = false;
    this.#frameHadEvent = false;
    this.#frameHadSnapshot = false;
    this.#frameLabels = [];
  }

  /** Note whether this frame ran scripted events (part of the capture policy). */
  markEvents(hadEvents: boolean): void {
    this.#frameHadEvent = hadEvents;
  }

  /** Preformatted text under this frame's image (`--scene`). */
  recordBlock(text: string): void {
    this.#entries.push({ kind: "block", frame: this.#currentFrame, text });
  }

  /**
   * A step threw (`frame` undefined before frame 0): the transcript ends with
   * the error line and the sketch's lines of the stack. The failed frame has no
   * image; the frames before it stay.
   */
  recordError(failure: { frame: number | undefined; step: string; error: unknown }): void {
    const { frame, step, error } = failure;
    const text = describeError(error);
    const at = sketchFrames(error instanceof Error ? error.stack : undefined).slice(0, 4);
    this.#entries.push({ kind: "error", frame, step, text, at });
    this.#errors.push(errorLine({ frame, step, text, at }));
  }

  /** Cost warnings: framed `warn:` lines that do not make the frame captured, also returned in `RunResult.warnings`. */
  recordCostWarnings(messages: readonly string[]): void {
    for (const message of messages) this.recordLog({ level: "warn", message, quiet: true });
    this.#costWarnings.push(...messages);
  }

  /**
   * Whether frame N is captured: the first, the last, every Nth, and frames with a log, an event or a snapshot.
   * With `snapshotsOnly`: snapshot frames, every Nth, and the last frame only when no snapshot came before it.
   */
  shouldCapture(frame: number): boolean {
    const { frames, every } = this.#deps;
    const nth = every > 0 && frame % every === 0;
    if (this.#deps.snapshotsOnly === true) return this.#frameHadSnapshot || nth || (frame === frames - 1 && !this.#sawSnapshot);
    return (
      frame === 0 ||
      frame === frames - 1 ||
      nth ||
      this.#frameHadLog ||
      this.#frameHadEvent ||
      this.#frameHadSnapshot
    );
  }

  /** Record captured frame N: its pixels, then the lines under its image, its scene outline and its cost warnings. */
  capture(...[frame, c]: [number, Capture]): void {
    this.#image(frame, c.pixels);
    for (const message of c.lines) this.recordLog({ level: "log", message });
    if (c.block !== undefined) this.recordBlock(c.block);
    this.recordCostWarnings(c.warnings);
  }

  /** Frame N's rendered pixels: a new PNG, or a reference to the last one when nothing changed. */
  #image(frame: number, pixels: Pixels): void {
    const hash = hashPixels(pixels);
    const labels = this.#frameLabels.slice();
    if (hash === this.#lastHash && this.#lastFile !== undefined) {
      this.#entries.push({ kind: "image", frame, labels, file: this.#lastFile, unchanged: true, zooms: this.#lastZooms });
      return;
    }
    const file = frameFileName(frame);
    this.#write(file, encodePng(pixels));
    this.#imageCount += 1;
    const zooms = (this.#deps.zooms ?? []).map((zoom, index) => {
      const zoomFile = zoomFileName(frame, index);
      this.#write(zoomFile, encodeZoomPng(pixels, { zoom, ratio: this.#deps.ratio ?? 1 }));
      return { file: zoomFile, label: zoomLabel(zoom) };
    });
    this.#lastZooms = zooms;
    this.#entries.push({ kind: "image", frame, labels, file, unchanged: false, zooms });
    this.#lastHash = hash;
    this.#lastFile = file;
  }

  get framesAttempted(): number {
    return this.#framesAttempted;
  }

  get errors(): readonly string[] {
    return this.#errors;
  }

  /** Write `bytes` as `file` beside the frames (e.g. `sound.wav`). */
  addFile(file: string, bytes: Uint8Array): void {
    this.#files.set(file, bytes);
  }

  /** `bytes` as `file` in out/, which is emptied before the run's first file. */
  #write(file: string, bytes: Uint8Array | string): void {
    const { outDir } = this.#deps;
    if (!this.#outReady) {
      rmSync(outDir, { recursive: true, force: true });
      mkdirSync(outDir, { recursive: true });
      this.#outReady = true;
    }
    writeFileSync(join(outDir, file), bytes);
  }

  /** Write the files added with `addFile` and the transcript, which names the frame images already written. */
  writeOutput(meta: RunMeta): RunResult {
    for (const [file, bytes] of this.#files) this.#write(file, bytes);
    // Written beside, then renamed: a run killed mid-write leaves no partial transcript.md.
    this.#write("transcript.md.partial", renderTranscript(meta, this.#entries));
    const transcriptPath = join(this.#deps.outDir, "transcript.md");
    renameSync(join(this.#deps.outDir, "transcript.md.partial"), transcriptPath);
    const lines = (level: LogLevel): string[] => this.#entries.flatMap((e) => (e.kind === "log" && e.level === level ? [`frame ${e.frame}: ${e.message}`] : []));
    return {
      transcriptPath,
      framesRun: this.#framesAttempted,
      imageCount: this.#imageCount,
      errors: [...this.#errors],
      warnings: [...this.#costWarnings],
      warnLines: lines("warn"),
      warnSummary: this.sketchWarningSummary(),
      errorLines: lines("error"),
      captures: this.#entries.flatMap((e) => (e.kind === "image" ? [{ frame: e.frame, labels: [...e.labels], file: e.file, unchanged: e.unchanged }] : [])),
    };
  }
}

/**
 * Route console.log/warn/error into the recorder's frame-tagged transcript for
 * the duration of a run. Returns a restore function; always call it in a finally.
 */
export function patchConsole(host: SketchHost): () => void {
  const original = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...args: unknown[]) => host.recordLog({ level: "log", message: formatArgs(args) });
  console.warn = (...args: unknown[]) => host.recordLog({ level: "warn", message: formatArgs(args) });
  console.error = (...args: unknown[]) => host.recordLog({ level: "error", message: formatArgs(args) });
  return () => {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
  };
}
