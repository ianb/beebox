import type { SoundtrackSpec } from "../core/soundtrack.js";
import type { MomentRecipe } from "../headless/moment-plan.js";
// The shape the browser runtime consumes a figure through — the same contract
// the CLI's LoadedTeaModule expresses, but for statically-imported (rather than
// dynamically-loaded) modules. A figure's own `update`/`draw` are typed against
// `DeepReadonly<Model>`; the runtime treats the model as opaque `unknown`, so the
// registry adapts each module across that one variance boundary (see registry.ts).
import type { SizeExport } from "../core/figure-size.js";
import type { Wake, AcceptsDecl, GesturesDecl, KeysDecl, ClickMsg, Msg, ParamsDecl, ParamValues, UpdateTools, DrawTools, Voice } from "../core/tea.js";

/** A figure module as the runtime folds it: params/size optional, model opaque. */
export interface PlaygroundModule {
  accepts?: AcceptsDecl;
  inputVersion?: 1;
  params?: ParamsDecl;
  size?: SizeExport;
  /** The keys the figure uses in a page; validated again by `attachFigure`. */
  keys?: KeysDecl;
  /** The wheel and pinch gestures the figure takes in a page; validated again by `attachFigure`. */
  gestures?: GesturesDecl;
  /** Image files `d.image` draws, as bytes; checked and decoded before `init`. */
  images?: Readonly<Record<string, Uint8Array>>;
  init?(u: UpdateTools): unknown;
  update?(model: unknown, msg: Msg | ClickMsg, u: UpdateTools): unknown;
  draw(d: DrawTools, model: unknown, p: ParamValues<ParamsDecl>): unknown;
  wake?(model: unknown, p: ParamValues<ParamsDecl>): Wake;
  sound?(model: unknown, p: ParamValues<ParamsDecl>): readonly Voice[];
  /** What the state means now, as data; added to handled events (see core/activity.ts). */
  summary?(model: unknown): Record<string, unknown>;
}

/** One selectable figure in the playground's tab bar. */
export interface FigurePresentation {
  readonly title?: string;
  readonly description?: string;
  readonly presentation?: { panel?: boolean; autoplay?: boolean; soundtrack?: SoundtrackSpec };
  /** The named moments a mount can start at (`moment`). */
  readonly moments?: Readonly<Record<string, MomentRecipe>>;
  /** JSON imports infer a string here. Only "gpu" and "svg" are valid. */
  readonly renderers?: { preferred?: string; checked?: readonly string[] };
}

export interface RegistryEntry {
  manifest?: FigurePresentation;
  id: string;
  label: string;
  module: PlaygroundModule;
}

/**
 * Adapt a statically-imported figure namespace to `PlaygroundModule`. A figure's
 * `init`/`update`/`draw` are typed with `DeepReadonly<Model>`, compatible with
 * the runtime's opaque-`unknown` model contract but not variance-assignable — so
 * this is the single blessed boundary cast (registry, demo, and tests reuse it
 * rather than each repeating the disable).
 */
export function asPlaygroundModule(raw: object): PlaygroundModule {
  // eslint-disable-next-line no-restricted-syntax -- contract boundary: a figure's init/update/draw are typed with DeepReadonly<Model>, compatible with the runtime's opaque-model contract but not variance-assignable
  return raw as unknown as PlaygroundModule;
}
