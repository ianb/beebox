/**
 * The cooking file: what is done and at what scale, for one recipe card, for
 * one day. It is a small JSON file under `_tmp/`, which git ignores and
 * housekeeping sweeps, so every open copy of the card and the box's agent
 * read the same progress and none of it is kept.
 */
import type { RecipeModel } from "./body-model.js";
import { operationInputs } from "./operations.js";
import * as z from "zod/mini";

/** Progress older than this is ignored. */
export const COOKING_LIFETIME_MS = 24 * 60 * 60 * 1000;

const scaleBySchema = z.object({ id: z.string(), amount: z.string(), unit: z.string() });
/** The amount of one ingredient the cook has, which set the scale. */
export type ScaleBy = z.infer<typeof scaleBySchema>;

const cookingSchema = z.object({
  /** When it last changed. */
  at: z.iso.datetime({ offset: true }),
  done: z._default(z.array(z.string()), []),
  scale: z._default(z.number().check(z.positive()), 1),
  by: z._default(z.nullable(scaleBySchema), null),
});
export type Cooking = z.infer<typeof cookingSchema>;

/** `_content/recipes/Pie.recipe.card` → `_tmp/cooking/content/recipes/Pie.recipe.card.json`. */
export function cookingPath(cardPath: string): string {
  // An area name is refused below the box root, so its underscore goes.
  return `_tmp/cooking/${cardPath.replace(/^_/, "")}.json`;
}

/** The file's progress, or null when it is malformed or a day old. */
export function parseCooking(text: string, now: number): Cooking | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    if (e instanceof SyntaxError) return null;
    throw e;
  }
  const parsed = cookingSchema.safeParse(raw);
  if (!parsed.success || isExpired(parsed.data, now)) return null;
  return parsed.data;
}

export function isExpired(cooking: Cooking, now: number): boolean {
  return now - Date.parse(cooking.at) > COOKING_LIFETIME_MS;
}

export function formatCooking(cooking: Cooking): string {
  return `${JSON.stringify(cooking, null, 2)}\n`;
}

/**
 * A change someone asked for, as its outcome ("mark cream done"), so applying
 * it to progress that moved on elsewhere cannot undo the other change.
 */
export type CookingChange =
  | { kind: "mark"; keys: readonly string[]; done: boolean }
  | { kind: "scale"; scale: number; by: ScaleBy | null }
  | { kind: "start-over" };

export function applyChange(cooking: Cooking | null, { change, now }: { change: CookingChange; now: number }): Cooking {
  const base = cooking ?? { at: "", done: [], scale: 1, by: null };
  // A tap saved late does not make newer progress look old.
  const at = new Date(Math.max(now, Date.parse(base.at) || 0)).toISOString();
  if (change.kind === "scale") return { ...base, at, scale: change.scale, by: change.by };
  // The scale belongs to the food on the counter, not to the marks.
  if (change.kind === "start-over") return { ...base, at, done: [] };
  const others = base.done.filter((key) => !change.keys.includes(key));
  return { ...base, at, done: change.done ? [...others, ...change.keys] : others };
}

export type OperationStatus = "done" | "ready" | "waiting";

/** Done, ready (everything it takes from other operations is done), or waiting. */
export function operationStatuses(model: RecipeModel, done: ReadonlySet<string>): Map<string, OperationStatus> {
  return new Map(model.operations.map((op) => {
    if (done.has(op.key)) return [op.key, "done"];
    return [op.key, operationInputs(model, op).every((key) => done.has(key)) ? "ready" : "waiting"];
  }));
}

/** The marks that finish a step: its operations, or the step itself when it has none. */
export function stepMarks(step: RecipeModel["steps"][number]): readonly string[] {
  return step.operations.length > 0 ? step.operations : [step.key];
}

/** The mark a before-you-start item leaves. */
export function beforeKey(item: string): string {
  return `before: ${item}`;
}
