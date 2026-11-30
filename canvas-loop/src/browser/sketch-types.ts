// The shape the browser runtime consumes a sketch through — the same contract
// the CLI's LoadedTeaModule expresses, but for statically-imported (rather than
// dynamically-loaded) modules. A sketch's own `update`/`draw` are typed against
// `DeepReadonly<Model>`; the runtime treats the model as opaque `unknown`, so the
// registry adapts each module across that one variance boundary (see registry.ts).
import type { CanvasSize, GesturesDecl, KeysDecl, Msg, ParamsDecl, ParamValues, StillsDecl, Util, View, Voice } from "../core/tea.js";

/** A sketch module as the runtime folds it: params/canvas optional, model opaque. */
export interface PlaygroundModule {
  params?: ParamsDecl;
  canvas?: CanvasSize;
  /** The keys the sketch uses in a page; validated again by `attachSketch`. */
  keys?: KeysDecl;
  /** The wheel and pinch gestures the sketch takes in a page; validated again by `attachSketch`. */
  gestures?: GesturesDecl;
  /** Image files `v.image` draws, as bytes; checked and decoded before `init`. */
  images?: Readonly<Record<string, Uint8Array>>;
  /** The stills `v.still` draws; checked by `attachSketch`'s loader. */
  stills?: StillsDecl;
  init(u: Util<ParamsDecl>): unknown;
  update(model: unknown, msg: Msg, u: Util<ParamsDecl>): unknown;
  draw(v: View, model: unknown, p: ParamValues<ParamsDecl>): unknown;
  sound?(model: unknown, p: ParamValues<ParamsDecl>): readonly Voice[];
  /** What the state means now, as data; added to handled events (see core/activity.ts). */
  activity?(model: unknown): Record<string, unknown>;
}

/** One selectable sketch in the playground's tab bar. */
export interface RegistryEntry {
  id: string;
  label: string;
  module: PlaygroundModule;
}

/**
 * Adapt a statically-imported sketch namespace to `PlaygroundModule`. A sketch's
 * `init`/`update`/`draw` are typed with `DeepReadonly<Model>`, compatible with
 * the runtime's opaque-`unknown` model contract but not variance-assignable — so
 * this is the single blessed boundary cast (registry, demo, and tests reuse it
 * rather than each repeating the disable).
 */
export function asPlaygroundModule(raw: object): PlaygroundModule {
  // eslint-disable-next-line no-restricted-syntax -- contract boundary: a sketch's init/update/draw are typed with DeepReadonly<Model>, compatible with the runtime's opaque-model contract but not variance-assignable
  return raw as unknown as PlaygroundModule;
}
