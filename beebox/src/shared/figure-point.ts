/**
 * A point a person selected in a figure, and the figure's state at the press.
 *
 * `FigurePoint` is small and travels with the selection: through the composer
 * draft, the iOS bridge and into the message. `FigureState` is the replay
 * recipe, saved as one file under `_tmp/chat/<id>/`, which `bbx figure run
 * --at <file>` renders. plan:figure-point-select.
 */
import { z } from "zod";

/** The most recorded input kept with a point, serialized. A longer recording is not saved at all. */
export const FIGURE_INPUTS_MAX_BYTES = 2 * 1024 * 1024;
/** The longest param value written into a point's state line. */
const VALUE_CAP = 80;

const scalars = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));

export const figureStateSchema = z.object({
  version: z.literal(1),
  /** The figure card, box-relative with a leading "/". */
  card: z.string().min(1),
  /** The embed's query string; "" for none. */
  embed: z.string(),
  /** The selected point, in the figure's own units. */
  point: z.object({ x: z.number(), y: z.number() }),
  /** dapple's `FigureRecording`, less the tick it was read at. */
  recording: z.object({
    seed: z.number().int(),
    at: z.number().int().nonnegative(),
    exact: z.boolean(),
    params: scalars,
    inputs: z.array(z.looseObject({ type: z.string() })),
  }),
});
export type FigureState = z.infer<typeof figureStateSchema>;

/** The state as saved, with the server's time. */
export const figureStateFileSchema = figureStateSchema.extend({ savedAt: z.string() });
export type FigureStateFile = z.infer<typeof figureStateFileSchema>;

export const figureStateIdSchema = z.uuid();
export const FIGURE_STATE_FILE = "figure-state.json";
/** Box-relative path of the state saved under `id`. */
export function figureStatePath(id: string): string {
  return `_tmp/chat/${id}/${FIGURE_STATE_FILE}`;
}

export function inputsBytes(inputs: readonly unknown[]): number {
  return new TextEncoder().encode(JSON.stringify(inputs)).length;
}

export const figurePointSchema = z.object({
  /** The figure's own units, or CSS pixels of the box it is shown in for a figure whose state is not recorded. */
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  /** For a finger tap, about how far off the point may be, in the same units; null for a mouse or pen. */
  tapError: z.number().nullish().transform((v) => v ?? null),
  /** Named drawings under the point, innermost first. */
  targets: z.array(z.string()),
  /** The embed's query string; "" for none. */
  embed: z.string(),
  /** What the figure is embedded in, and where; a null `ref` is a chat reply. Null for a figure open on its own. */
  // Swift leaves a nil field out, so absent reads as null here, in `tapError` and in `stateFile`.
  host: z.object({ ref: z.string().nullish().transform((v) => v ?? null), position: z.string() }).nullish().transform((v) => v ?? null),
  /** The figure's state in words, or why there is none. */
  state: z.string(),
  /** Box path of the saved state. */
  stateFile: z.string().nullish().transform((v) => v ?? null),
});
export type FigurePoint = z.infer<typeof figurePointSchema>;

/** `moon`, or `moon, inside planets`. */
function targetWords(targets: readonly string[]): string {
  const [first, ...rest] = targets;
  if (first === undefined) return "";
  return rest.length === 0 ? first : `${first}, inside ${rest.join(", inside ")}`;
}

/** The pill's label, and the selection's text. */
export function figurePointLabel(name: string, targets: readonly string[]): string {
  const [first] = targets;
  return `Point in ${name}${first === undefined ? "" : `, on ${first}`}`;
}

export function figurePointPosition(point: Pick<FigurePoint, "x" | "y" | "width" | "height" | "tapError" | "targets">): string {
  const at = `point ${String(point.x)},${String(point.y)} in a ${String(point.width)}×${String(point.height)} figure${point.tapError === null ? "" : ` (a finger tap: may be off by about ${String(point.tapError)})`}`;
  return point.targets.length === 0 ? at : `${at}; on ${targetWords(point.targets)}`;
}

function paramWords(params: Readonly<Record<string, string | number | boolean>>): string[] {
  return Object.entries(params).map(([name, value]) => {
    const flat = String(value).replace(/\s+/gu, " ");
    return `${name}=${flat.length > VALUE_CAP ? `${flat.slice(0, VALUE_CAP - 1)}…` : flat}`;
  });
}

/** A recorded state in words: `tick 240, playing; speed=2; seed 42`, then anything that makes the render differ. */
export function figureStateWords(a: {
  timed: boolean;
  paused: boolean;
  /** Param values at the press. */
  params: Readonly<Record<string, string | number | boolean>>;
  recording: FigureState["recording"];
  /** The figure's code mounted a module it built itself, which the headless run does not see. */
  ownModule: boolean;
  /** The recording's size when it was too long to save. */
  tooLong: number | null;
}): string {
  const when = a.timed ? `tick ${String(a.recording.at)}, ${a.paused ? "paused" : "playing"}` : `after ${String(a.recording.at)} input${a.recording.at === 1 ? "" : "s"}`;
  const params = paramWords(a.params);
  return [
    when,
    ...(params.length === 0 ? [] : [params.join(", ")]),
    `seed ${String(a.recording.seed)}`,
    ...(a.tooLong === null ? [] : [`cannot be rendered again: the recording of what was done to the figure is too long to keep (${Math.round(a.tooLong / 1024).toLocaleString("en-US")} KB)`]),
    ...(a.tooLong === null && !a.recording.exact ? ["the render may be one tick later than what was on screen"] : []),
    ...(a.tooLong === null && a.ownModule ? ["the figure's code builds it for this embed, so the render may differ"] : []),
  ].join("; ");
}

export function figureRenderCommand(stateFile: string): string {
  return `bbx figure run --at ${stateFile}`;
}
