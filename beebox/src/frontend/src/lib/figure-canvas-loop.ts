/**
 * The beebox side of a canvas-loop figure's `lib.mountSketch(mount, opts)`
 * call (plan `plan:figure-check`). FigureMount hands the sketch a copy
 * of the canvas-loop browser namespace whose `mountSketch`:
 *
 * - console-warns once per card param that the module declares with a type
 *   the card's type cannot map to. A card param the module does not declare
 *   is quiet: a factory may read it from `figure.params`, and `bbx figure
 *   run` names such params for the agent;
 * - chains the sketch's own `onEvent` and reports learner activity as
 *   `explored`: declared param values, handled names and the named drawing
 *   a handled pointer input landed on; never coordinates, raw keys or model
 *   state. Each report also goes to the activity log with the sketch's `activity(model)` value when it has one;
 * - hands every failure after mount to the card first, then to the sketch's
 *   own `onError`, so the card can show it in the figure's place
 *   (`figureNotice`);
 * - drops the `inspect` and `gpu` options, which hand over or replace the
 *   page's shared GPU device: sketch code builds scenes and never holds the
 *   device (FigureMount also leaves `attachSketch` out of the library);
 * - sets the module's `keys` and `gestures` from the sketch's named
 *   exports, so the factory's module literal need not repeat them (a literal
 *   that disagrees is an error), and drops `engage`: a card figure never
 *   takes keys or the wheel on load (plan:canvas-loop-figure-keys,
 *   plan:canvas-loop-wheel-and-pinch). Wheel and pinch inputs are not
 *   activity: a pan or zoom is a coordinate, one per wheel event;
 * - sets the module's `stills` from the sketch's `stills` export and passes
 *   `stillImages`, the tile directories the box built for this module's
 *   exact code (plan:canvas-loop-tiles, Track 4; plan:canvas-loop-tiles-phase2.subplan). A module that declares stills and
 *   carries no images warns once, naming the command that builds them. A
 *   sketch's own `stillImages` option is dropped: the host owns the images.
 */

import type * as CanvasLoopBrowser from "@ianbicking/canvas-loop/browser";
import type { EmittedEvent } from "@ianbicking/canvas-loop/browser";
import type { ReportActivity } from "@core/chat/card-activity.js";
import { FIGURE_STILLS_EXPORT, readFigureStillPaths } from "@shared/figure-stills";
import { apiRawFileUrl } from "../api-core";
import { errorMessage } from "@shared/error-guards";
import { isRecord } from "@shared/is-record";
import type { FigureParamDecl, FigureParamType } from "./figure-params";

type CanvasLoopLib = typeof CanvasLoopBrowser;

/** Longest activity detail sent; a longer one is cut with an ellipsis. */
const DETAIL_CAP = 200;

/** The canvas-loop declaration types each card param type can map to. */
const MODULE_TYPES_FOR: Record<FigureParamType, readonly string[]> = { string: ["select", "text"], number: ["number"], boolean: ["boolean"] };

/**
 * The activity detail for one recorded input, or null when it says nothing
 * the agent should hear: a param change names the param and its value; any
 * other input counts only when the sketch marked it handled, and a pointer
 * input adds the innermost named drawing it landed on.
 */
function figureActivityDetail(event: EmittedEvent): string | null {
  if (event.type === "wheel" || event.type === "pinch") return null;
  let detail: string;
  if (event.type === "param") detail = `set ${event.name} = ${String(event.value)}`;
  else if (event.handled !== undefined && event.handled.length > 0) {
    const target = event.targets?.[0];
    detail = `pressed ${event.handled.join(", ")}${target === undefined ? "" : ` on ${target}`}`;
  } else return null;
  return detail.length > DETAIL_CAP ? `${detail.slice(0, DETAIL_CAP - 1)}…` : detail;
}

/**
 * One warning per card param the canvas-loop module declares with a type the
 * card type does not map to. A param the module does not declare is no
 * mismatch: the factory reads it from `figure.params`, and `bbx figure run`
 * names it. `module` is the sketch's untrusted `opts.module`.
 */
function paramMismatches(declared: readonly FigureParamDecl[], module: unknown): string[] {
  const moduleParams = isRecord(module) && isRecord(module.params) ? module.params : {};
  const out: string[] = [];
  for (const decl of declared) {
    const entry = moduleParams[decl.name];
    const moduleType = isRecord(entry) && typeof entry.type === "string" ? entry.type : null;
    if (moduleType !== null && !MODULE_TYPES_FOR[decl.type].includes(moduleType)) {
      out.push(`figure params: card param "${decl.name}" is ${decl.type}, but the module declares it ${moduleType} (card string→select or text, number→number, boolean→boolean)`);
    }
  }
  return out;
}

type MountSketch = CanvasLoopLib["mountSketch"];

/** The declarations the wrapper sets on the module from the sketch's named exports. */
type DeclName = "keys" | "gestures" | "stills";

/** A canvas-loop module's stills: its `stills` export, the tile directory URLs (ending in `/`) built for its code (none: not built), and the card, for the warning. */
export interface FigureStills {
  decl: unknown;
  images: Readonly<Record<string, { tiles: string }>> | undefined;
  card: string;
}

/** A canvas-loop module's stills with the file URLs of the tile directories built for its code (`"bbx:stills"`), or undefined when it declares none. */
export function moduleStills(imported: { stills?: unknown; [FIGURE_STILLS_EXPORT]?: unknown }, a: { apiBase: string; card: string }): FigureStills | undefined {
  if (imported.stills === undefined) return undefined;
  const paths = readFigureStillPaths(imported[FIGURE_STILLS_EXPORT]);
  const images = paths === undefined ? undefined : Object.fromEntries(Object.entries(paths).map(([name, path]) => [name, { tiles: apiRawFileUrl(a.apiBase, path) }]));
  return { decl: imported.stills, images, card: a.card };
}

/** A factory's module literal carries `keys` or `gestures` the sketch's named export does not: `bbx figure run` would not see them. */
class FigureKeysMismatchError extends Error {
  name = "FigureKeysMismatchError";
  constructor(options: { exported: boolean; name: DeclName }) {
    const { name } = options;
    super(options.exported
      ? `the module literal's ${name} differ from the sketch's ${name} export: drop ${name} from the literal, the export is enough`
      : `the module literal has ${name} but the sketch exports none: move them to export const ${name}, which bbx figure run reads`);
  }
}

/** A keys or gestures declaration as a comparable string: `use` in order (a key set; every gesture entry, so a repeat the validator refuses still differs), the hint and its corner. */
function declIdentity(decl: unknown, name: DeclName): string {
  if (!isRecord(decl)) return JSON.stringify(decl);
  // Entries as JSON, so a number is never taken for the string the export declares.
  const entries = Array.isArray(decl.use) ? decl.use.map((k: unknown) => JSON.stringify(k)) : undefined;
  const use = entries === undefined ? decl.use : (name === "keys" ? [...new Set(entries)] : entries).toSorted();
  return JSON.stringify({ use, hint: decl.hint, hintCorner: decl.hintCorner });
}

/** The module with the sketch's named `name` export set on it (see the module comment). */
function withDecl(module: unknown, a: { name: DeclName; exported: unknown }): unknown {
  if (!isRecord(module)) return module;
  const { name, exported } = a;
  if (module[name] !== undefined && exported === undefined) throw new FigureKeysMismatchError({ exported: false, name });
  if (exported === undefined) return module;
  // Stills hold draw functions: only the export itself agrees with it.
  const differs = name === "stills" ? module[name] !== exported : declIdentity(module[name], name) !== declIdentity(exported, name);
  if (module[name] !== undefined && differs) throw new FigureKeysMismatchError({ exported: true, name });
  return { ...module, [name]: exported };
}

/** Return `lib` with its `mountSketch` wrapped for this figure (see the module comment). */
export function wrapCanvasLoopLib<L extends Pick<CanvasLoopLib, "mountSketch">>(lib: L, harness: {
  declared: readonly FigureParamDecl[];
  /** Logs the figure's actions (`useCardActivityReporter`); absent means none. */
  report?: ReportActivity;
  /** The card's error handler: hears every mount failure, before the sketch's own `onError`. */
  onError: (error: unknown) => void;
  /** The dev build: the figure logs canvas-loop's cost warnings (a frame whose work passes its budget). */
  costWarnings?: boolean;
  /** The sketch module's named `keys` export, if any. */
  moduleKeys?: unknown;
  /** The sketch module's named `gestures` export, if any. */
  moduleGestures?: unknown;
  /** The sketch module's `stills` export and the images built for it, if it has one. */
  moduleStills?: FigureStills;
}): L {
  const warned = new Set<string>();
  const { report } = harness;
  // Each handler in its own `try`: the host always hears the error, whatever the sketch's callback does.
  const onErrorFor = (sketchOnError: ((error: unknown) => void) | undefined) => (error: unknown) => {
    try {
      harness.onError(error);
    } catch (e) {
      console.error("figure host onError threw", e);
    }
    if (sketchOnError === undefined) return;
    try {
      sketchOnError(error);
    } catch (e) {
      console.error("figure sketch onError threw", e);
    }
  };
  const wrap = (inner: MountSketch): MountSketch => (mount, opts) => {
    for (const warning of paramMismatches(harness.declared, opts.module)) {
      if (warned.has(warning)) continue;
      warned.add(warning);
      console.warn(warning);
    }
    const sketchOnEvent = opts.onEvent;
    const onEvent = report === undefined ? sketchOnEvent : (event: EmittedEvent) => {
      sketchOnEvent?.(event);
      const detail = figureActivityDetail(event);
      if (detail === null) return;
      report("explored", detail, event.activity);
    };
    const stills = harness.moduleStills;
    const unbuilt = stills === undefined || stills.images !== undefined ? undefined : `figure ${stills.card}: stills not built for this code: run bbx figure stills ${stills.card}`;
    if (unbuilt !== undefined && !warned.has(unbuilt)) {
      warned.add(unbuilt);
      console.warn(unbuilt);
    }
    const { inspect: _inspect, gpu: _gpu, engage: _engage, stillImages: _stillImages, ...sketchOpts } = opts;
    const declared = withDecl(withDecl(opts.module, { name: "keys", exported: harness.moduleKeys }), { name: "gestures", exported: harness.moduleGestures });
    return inner(mount, {
      ...sketchOpts,
      module: withDecl(declared, { name: "stills", exported: stills?.decl }),
      ...(stills?.images === undefined ? {} : { stillImages: stills.images }),
      ...(onEvent !== undefined ? { onEvent } : {}),
      ...(harness.costWarnings === true ? { costWarnings: true } : {}),
      onError: onErrorFor(opts.onError),
    });
  };
  return { ...lib, mountSketch: wrap(lib.mountSketch) };
}

/** What the card shows in a figure's place when it cannot draw (canvas-loop box figures plan, C3). */
export interface FigureNotice {
  /** `outdated`: written for the earlier canvas-loop; `no-webgpu`, `no-adapter`: this device cannot draw it; `error`: anything else. */
  kind: "outdated" | "no-webgpu" | "no-adapter" | "error";
  /** The technical line: for `outdated`, `<call> was removed: <replacement>`. */
  detail: string;
}

/**
 * The notice for a figure failure. canvas-loop's errors are matched by
 * `name`, since they come from a lazily loaded chunk; a string is a compile
 * error from the module route.
 */
export function figureNotice(error: unknown): FigureNotice {
  if (typeof error === "string") return { kind: "error", detail: error };
  const name = isRecord(error) && typeof error.name === "string" ? error.name : "";
  if (name === "RemovedCallError" && isRecord(error) && typeof error.call === "string" && typeof error.replacement === "string") {
    return { kind: "outdated", detail: `${error.call} was removed: ${error.replacement}` };
  }
  const detail = errorMessage(error);
  if (name === "NoWebGpuError") return { kind: "no-webgpu", detail };
  if (name === "NoGpuAdapterError") return { kind: "no-adapter", detail };
  return { kind: "error", detail };
}
