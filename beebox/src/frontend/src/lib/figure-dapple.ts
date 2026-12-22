/**
 * The beebox side of a dapple figure's `dapple.mountFigure(mount, opts)`
 * call (plan `plan:figure-check`). FigureMount hands the figure's factory a
 * copy of the dapple browser namespace whose `mountFigure`:
 *
 * - mounts the entry's own named exports (`accepts`, `size`, `images`,
 *   `init`, `update`, `draw`, `wake`, `sound`, `summary`) when the factory
 *   passes no `module`: `bbx figure run` loads the same named exports, so
 *   the browser and the run see one figure. A factory that builds its figure
 *   from the embed link (a size or a list of options that depends on
 *   `figure.params`) passes that `module` and it is mounted as given
 *   (plan:dapple-december-migration);
 * - passes the figure's manifest (the route's `bbxFigureManifest`) and the
 *   renderer the manifest prefers, if it names one. With none, dapple
 *   chooses: SVG for a figure that declares no time (so it draws without
 *   WebGPU), retrying on the GPU when the first drawing needs it, and the
 *   GPU for a timed figure. The factory's own `manifest` and `renderer` are
 *   dropped, since the host supplies both;
 * - console-warns once per card param that the figure declares with a type
 *   the card's type cannot map to. A card param the figure does not declare
 *   is quiet: a factory may read it from `figure.params`, and `bbx figure
 *   run` names such params for the agent;
 * - chains the figure's own `onEvent` and reports learner activity as
 *   `explored`: declared param values, handled names and the named drawing
 *   a handled pointer input landed on; never coordinates, raw keys or model
 *   state. Each report also goes to the activity log with the figure's
 *   `summary(model)` value when it has one. Wheel and pinch inputs are not
 *   activity: a pan or zoom is a coordinate, one per wheel event;
 * - hands every failure after mount to the card first, then to the figure's
 *   own `onError`, so the card can show it in the figure's place
 *   (`figureNotice`);
 * - drops the `inspect` and `gpu` options, which hand over or replace the
 *   page's shared GPU device: figure code builds scenes and never holds the
 *   device (FigureMount also leaves `attachFigure` out of the library); and
 *   drops `engage`: a card figure never takes keys or the wheel on load
 *   (plan:dapple-figure-keys, plan:dapple-wheel-and-pinch).
 */

import type * as DappleBrowser from "@ianb/dapple/browser";
import type { EmittedEvent, MountFigureOptions } from "@ianb/dapple/browser";
import type { ReportActivity } from "@core/chat/card-activity.js";
import { errorMessage } from "@shared/error-guards";
import { isRecord } from "@shared/is-record";
import type { FigureParamDecl, FigureParamType } from "./figure-params";
import type { DappleMount } from "./figure-point/registry";

type DappleLib = typeof DappleBrowser;

/** Longest activity detail sent; a longer one is cut with an ellipsis. */
const DETAIL_CAP = 200;

/** The dapple declaration types each card param type can map to. */
const MODULE_TYPES_FOR: Record<FigureParamType, readonly string[]> = { string: ["select", "text"], number: ["number"], boolean: ["boolean"] };

/**
 * The activity detail for one recorded input, or null when it says nothing
 * the agent should hear: a param change names the param and its value; any
 * other input counts only when the figure marked it handled, and a pointer
 * input adds the innermost named drawing it landed on. An input dapple
 * replays after a seek back is not reported again.
 */
function figureActivityDetail(event: EmittedEvent): string | null {
  if (event.replayed === true || event.type === "wheel" || event.type === "pinch") return null;
  let detail: string;
  if (event.type === "param") detail = `set ${event.name} = ${String(event.value)}`;
  else if (event.handled !== undefined && event.handled.length > 0) {
    const target = event.targets?.[0];
    detail = `pressed ${event.handled.join(", ")}${target === undefined ? "" : ` on ${target}`}`;
  } else return null;
  return detail.length > DETAIL_CAP ? `${detail.slice(0, DETAIL_CAP - 1)}…` : detail;
}

/**
 * One warning per card param the figure declares with a type the card type
 * does not map to. A param the figure does not declare is no mismatch: the
 * factory reads it from `figure.params`, and `bbx figure run` names it.
 * `module` is the entry's untrusted namespace; its params are
 * `accepts.params`.
 */
function paramMismatches(declared: readonly FigureParamDecl[], module: unknown): string[] {
  const accepts = isRecord(module) && isRecord(module.accepts) ? module.accepts : {};
  const moduleParams = isRecord(accepts.params) ? accepts.params : {};
  const out: string[] = [];
  for (const decl of declared) {
    const entry = moduleParams[decl.name];
    const moduleType = isRecord(entry) && typeof entry.type === "string" ? entry.type : null;
    if (moduleType !== null && !MODULE_TYPES_FOR[decl.type].includes(moduleType)) {
      out.push(`figure params: card param "${decl.name}" is ${decl.type}, but the figure declares it ${moduleType} (card string→select or text, number→number, boolean→boolean)`);
    }
  }
  return out;
}

/** The manifest fields the figure route sends (`bbxFigureManifest`) and `mountFigure` reads. */
export interface FigureManifest {
  description?: string;
  presentation?: { panel?: boolean; autoplay?: boolean };
  renderers?: { preferred?: "gpu" | "svg" };
}

/** What a figure's factory passes: `mountFigure`'s options; `module` only when it builds the figure from the embed link. */
type FactoryOptions = Omit<MountFigureOptions, "module"> & { module?: unknown };

type MountFigure = DappleLib["mountFigure"];

/** The library a figure's factory receives: `mountFigure` takes its options without a module. */
type WrappedLib<L> = Omit<L, "mountFigure"> & { mountFigure: (mount: HTMLElement, opts: FactoryOptions) => ReturnType<MountFigure> };

/** Return `lib` with its `mountFigure` wrapped for this figure (see the module comment). */
export function wrapDappleLib<L extends Pick<DappleLib, "mountFigure">>(lib: L, harness: {
  declared: readonly FigureParamDecl[];
  /** The entry's module namespace: its named exports are the figure. */
  module: unknown;
  /** The figure's manifest, when it has a `dapple.json`. */
  manifest?: FigureManifest;
  /** Logs the figure's actions (`useCardActivityReporter`); absent means none. */
  report?: ReportActivity;
  /** The card's error handler: hears every mount failure, before the figure's own `onError`. */
  onError: (error: unknown) => void;
  /** Hears each mount this figure makes, for select mode (`lib/figure-point/registry.ts`). */
  onMount?: (mounted: DappleMount) => void;
  /** The dev build: the figure logs dapple's cost warnings (a tick whose work passes its budget). */
  costWarnings?: boolean;
}): WrappedLib<L> {
  const warned = new Set<string>();
  const { report, manifest } = harness;
  // Each handler in its own `try`: the host always hears the error, whatever the figure's callback does.
  const onErrorFor = (figureOnError: ((error: unknown) => void) | undefined) => (error: unknown) => {
    try {
      harness.onError(error);
    } catch (e) {
      console.error("figure host onError threw", e);
    }
    if (figureOnError === undefined) return;
    try {
      figureOnError(error);
    } catch (e) {
      console.error("figure onError threw", e);
    }
  };
  const wrap = (inner: MountFigure) => (mount: HTMLElement, opts: FactoryOptions): ReturnType<MountFigure> => {
    const module = opts.module ?? harness.module;
    for (const warning of paramMismatches(harness.declared, module)) {
      if (warned.has(warning)) continue;
      warned.add(warning);
      console.warn(warning);
    }
    const figureOnEvent = opts.onEvent;
    const onEvent = report === undefined ? figureOnEvent : (event: EmittedEvent) => {
      // Read before the figure's callback, which could change the event.
      const detail = figureActivityDetail(event);
      figureOnEvent?.(event);
      if (detail === null) return;
      report("explored", detail, event.summary);
    };
    const { inspect: _inspect, gpu: _gpu, engage: _engage, module: _module, manifest: _manifest, renderer: _renderer, ...figureOpts } = opts;
    const handle = inner(mount, {
      ...figureOpts,
      module,
      ...(manifest === undefined ? {} : { manifest }),
      ...(manifest?.renderers?.preferred === undefined ? {} : { renderer: manifest.renderers.preferred }),
      ...(onEvent !== undefined ? { onEvent } : {}),
      ...(harness.costWarnings === true ? { costWarnings: true } : {}),
      onError: onErrorFor(opts.onError),
    });
    harness.onMount?.({ handle, ownModule: opts.module !== undefined && opts.module !== harness.module });
    return handle;
  };
  return { ...lib, mountFigure: wrap(lib.mountFigure) };
}

/** What the card shows in a figure's place when it cannot draw (dapple box figures plan, C3). */
export interface FigureNotice {
  /** `no-webgpu`, `no-adapter`: this device cannot draw it; `error`: anything else. */
  kind: "no-webgpu" | "no-adapter" | "error";
  /** The technical line. */
  detail: string;
}

/**
 * The notice for a figure failure. dapple's errors are matched by
 * `name`, since they come from a lazily loaded chunk; a string is a compile
 * error from the module route.
 */
export function figureNotice(error: unknown): FigureNotice {
  if (typeof error === "string") return { kind: "error", detail: error };
  const name = isRecord(error) && typeof error.name === "string" ? error.name : "";
  const detail = errorMessage(error);
  if (name === "NoWebGpuError") return { kind: "no-webgpu", detail };
  if (name === "NoGpuAdapterError") return { kind: "no-adapter", detail };
  return { kind: "error", detail };
}
