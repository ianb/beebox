// The recorder's bookkeeping for messages: whether `draw` is running (DrawTools
// kept past `draw` must refuse to record), the frame's identity (a DrawingSymbol
// handle from another frame is refused by `use`), and testing-mode warnings,
// each naming the figure's line and given once per run, and performance hints.
import { SketchUsageError } from "../../../core/errors.js";
import { atSketchLine } from "../../call-site.js";
import type { SceneNode } from "../../nodes.js";
import type { CallSite } from "../../call-site.js";

/** Testing mode warns of at most this many drawings made and not returned in one frame. */
const UNRETURNED_PER_FRAME = 8;

/** Where a recorder gives each log, warning and hint as it happens. */
export type NoteSink = (note: { kind: "log" | "warn" | "hint"; message: string; sketch?: SketchWarning }) => void;

/** A warning the figure raised (`u.warn`, `d.warn`), given to the sink on every call: the sink decides which calls it names and which it only counts. */
export interface SketchWarning {
  readonly key: string;
  /** ` (at file:line:col)`, or "". */
  readonly at: string;
}

export class RecorderNotes {
  readonly #sink: NoteSink | undefined;
  /** Warnings already given this run. */
  readonly #warned = new Set<string>();
  #drawing = false;
  #warnings: string[] = [];
  #hints: string[] = [];
  /** This frame's identity. */
  frame: object = {};

  constructor(sink?: NoteSink) {
    this.#sink = sink;
  }

  /** A new frame: `draw` runs, with no warnings yet. */
  begin(): void {
    this.#drawing = true;
    this.#warnings = [];
    this.#hints = [];
    this.frame = {};
  }

  /** `draw` returned (or threw): the frame's warnings and performance hints. */
  end(): { warnings: string[]; hints: string[] } {
    this.#drawing = false;
    return { warnings: this.#warnings, hints: this.#hints };
  }

  /** Throw unless `draw` is running: DrawTools kept past `draw` (in the model, a module variable or a timer) record nothing. */
  live(call: string): void {
    if (!this.#drawing) throw new SketchUsageError({ detail: `d.${call} called outside draw: DrawTools record only while draw runs; keep what you need in the model and draw it from draw` });
  }

  /** A `d.log` line, given to the sink as it happens; returns it. */
  log(message: string): string {
    this.#sink?.({ kind: "log", message });
    return message;
  }

  /** A warning naming the figure's line, given once per run for each `once` key and line. */
  warn(once: string, message: string): void {
    this.#note(this.#warnings, { once, message, kind: "warn" });
  }

  /** A warning the figure raised (`d.warn`, `u.warn`), given to the sink on every call (`site` is ` (at file:line:col)` when the caller found it, as the runner cannot from where it stands). */
  sketchWarn(a: { key: string; message: string; site?: string }): void {
    const at = a.site ?? atSketchLine();
    this.#sink?.({ kind: "warn", message: `${a.key}: ${a.message}${at} (docs/draw-basics.md#other-drawtools-members)`, sketch: { key: a.key, at } });
  }

  /** A warning found after the call that made it (at the frame's end), naming the line `line` that call kept; once per run, as `warn`. Returns whether it was given. */
  warnAt(once: string, a: { message: string; line: string | undefined }): boolean {
    return this.#note(this.#warnings, { once, message: a.message, kind: "warn", at: a.line === undefined ? "" : ` (at ${a.line})` });
  }

  /** A performance hint (draft section 10): nothing is wrong, but something costs every frame. Once per run, as `warn`. */
  hint(once: string, message: string): void {
    this.#note(this.#hints, { once: `hint ${once}`, message, kind: "hint" });
  }

  /** A performance or usage hint found after the call that made it, naming that call's line `line`; once per run, as `hint`. */
  hintAt(once: string, a: { message: string; line: string | undefined }): void {
    this.#note(this.#hints, { once: `hint ${once}`, message: a.message, kind: "hint", at: a.line === undefined ? "" : ` (at ${a.line})` });
  }

  /** Whether the note was given (false when this run gave it before). */
  #note(into: string[], a: { once: string; message: string; kind: "warn" | "hint"; at?: string }): boolean {
    const at = a.at ?? atSketchLine();
    if (this.#warned.has(a.once + at)) return false;
    this.#warned.add(a.once + at);
    into.push(a.message + at);
    this.#sink?.({ kind: a.kind, message: a.message + at });
    return true;
  }

  /** Testing mode: one warning per line for nodes made this frame (`made`, with their call) that no container, symbol body or `draw` returned. */
  warnUnreturned(made: ReadonlyMap<SceneNode, string> | undefined, sites: WeakMap<SceneNode, CallSite> | undefined): void {
    if (made === undefined || made.size === 0) return;
    let given = 0;
    for (const [node, call] of made) {
      const line = sites?.get(node)?.line;
      // A line warned before (this frame or an earlier one) gives nothing and does not count.
      if (this.warnAt(`unreturned ${call}`, { message: `d.${call} made a drawing that was not returned; put it in the list draw returns, or in a container's children (docs/draw-basics.md#mistakes-and-what-you-see)`, line })) given++;
      if (given === UNRETURNED_PER_FRAME) break;
    }
  }
}
