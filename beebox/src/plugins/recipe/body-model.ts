/**
 * Reads a recipe body into its parts: ingredients, operations, steps and
 * yield. Validation (`operations.ts`) and the view both start here, so they
 * agree on what a card says.
 */
import Markdoc from "@markdoc/markdoc";
import type { Node } from "@markdoc/markdoc";
import * as z from "zod/mini";

/** An amount and its unit as written; `""` when the card gives none. */
export interface Ingredient {
  id: string | null;
  amount: string;
  unit: string;
  name: string;
  /** Marked `round="loose"`: nobody measures it exactly. */
  loose: boolean;
  /** Written inside a step, not in the ingredient list. */
  inStep: boolean;
}

/**
 * One thing an operation takes. A `ref` names an ingredient or an operation;
 * with an amount or a note it is a portion of it.
 */
export type OperationInput =
  | { kind: "ref"; id: string; amount?: string | undefined; unit?: string | undefined; note?: string | undefined }
  | { kind: "text"; text: string; amount?: string | undefined; unit?: string | undefined };

export interface Operation {
  /** The mark it leaves when done: its `id`, else its label. */
  key: string;
  label: string;
  inputs: OperationInput[];
  /** Entries of `with` that are not a usable input, as written. */
  malformed: string[];
  /** Index into `steps`, or null when written outside a step. */
  step: number | null;
  /** Written inside another operation. */
  nested: boolean;
}

export interface Step {
  /** The mark it leaves when it has no operations: its opening words. */
  key: string;
  /** First line of the step in the body; the rendered step carries the same number. */
  line: number;
  /** Text outside ingredient tags, where an amount does not scale. */
  plainText: string;
  /** Keys of the operations inside. */
  operations: string[];
}

/** What the recipe makes: the number that scales, and the words around it. */
export interface Yield { amount: string; text: string }

export interface RecipeModel {
  yields: Yield[];
  ingredients: Ingredient[];
  operations: Operation[];
  steps: Step[];
}

// `zod/mini` because the view bundles this file: the full library adds 570 KB.
const quantity = z.optional(z.pipe(z.union([z.string(), z.number()]), z.transform(String)));
const portionSchema = z.strictObject({ id: z.string().check(z.minLength(1)), amount: quantity, unit: z.optional(z.string()), note: z.optional(z.string()) });
const textSchema = z.strictObject({ text: z.string().check(z.minLength(1)), amount: quantity, unit: z.optional(z.string()) });

const STEP_KEY_LENGTH = 48;

function attr(node: Node, name: string): string {
  const value: unknown = node.attributes[name];
  return typeof value === "string" ? value.trim() : "";
}

/** The words of a node, without the text of tags `skip` names. */
function textOf(node: Node, skip: ReadonlySet<string>): string {
  if (node.type === "text" || node.type === "code") {
    const content: unknown = node.attributes["content"];
    return typeof content === "string" ? content : "";
  }
  if (node.type === "softbreak" || node.type === "hardbreak") return " ";
  if (node.tag !== undefined && skip.has(node.tag)) return " ";
  const separator = node.type === "tag" || node.type === "document" || node.type === "item" ? " " : "";
  return node.children.map((child) => textOf(child, skip)).join(node.inline ? "" : separator);
}

const NOTHING: ReadonlySet<string> = new Set();
const INGREDIENTS: ReadonlySet<string> = new Set(["ingredient"]);

function squeeze(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The mark an operation leaves, from its tag's attributes. */
export function operationKey(attributes: Record<string, unknown>): string {
  const { id, do: label } = attributes;
  if (typeof id === "string" && id !== "") return id;
  return typeof label === "string" ? label.trim() : "";
}

function readInput(raw: unknown): OperationInput | null {
  if (typeof raw === "string") return raw === "" ? null : { kind: "ref", id: raw };
  const portion = portionSchema.safeParse(raw);
  if (portion.success) return { kind: "ref", ...portion.data };
  const text = textSchema.safeParse(raw);
  return text.success ? { kind: "text", ...text.data } : null;
}

/** `with`, or the operation before when there is none. */
function readInputs(node: Node, previous: string | null): { inputs: OperationInput[]; malformed: string[] } {
  const raw: unknown = node.attributes["with"];
  if (raw === undefined) return { inputs: previous === null ? [] : [{ kind: "ref", id: previous }], malformed: [] };
  if (!Array.isArray(raw)) return { inputs: [], malformed: [JSON.stringify(raw)] };
  const inputs: OperationInput[] = [];
  const malformed: string[] = [];
  for (const entry of raw) {
    const input = readInput(entry);
    if (input === null) malformed.push(JSON.stringify(entry));
    else inputs.push(input);
  }
  return { inputs, malformed };
}

/** `text`, or `text (2)` when the key is taken. */
export function distinct(text: string, taken: ReadonlySet<string>): string {
  if (!taken.has(text)) return text;
  let n = 2;
  while (taken.has(`${text} (${String(n)})`)) n += 1;
  return `${text} (${String(n)})`;
}

function stepKey(node: Node, taken: ReadonlySet<string>): string {
  const words = squeeze(textOf(node, NOTHING));
  const cut = words.length <= STEP_KEY_LENGTH ? words : words.slice(0, words.lastIndexOf(" ", STEP_KEY_LENGTH));
  return distinct(`step: ${cut}`, taken);
}

export function readRecipe(body: string): RecipeModel {
  const model: RecipeModel = { yields: [], ingredients: [], operations: [], steps: [] };
  const stepKeys = new Set<string>();
  const visit = (node: Node, inside: { step: number | null; operation: boolean }): void => {
    let next = inside;
    if (node.tag === "yield") {
      model.yields.push({ amount: attr(node, "amount"), text: squeeze(textOf(node, NOTHING)) });
    } else if (node.tag === "ingredient") {
      model.ingredients.push({
        id: attr(node, "id") || null,
        amount: attr(node, "amount"),
        unit: attr(node, "unit"),
        name: squeeze(textOf(node, NOTHING)),
        loose: attr(node, "round") === "loose",
        inStep: inside.step !== null,
      });
    } else if (node.tag === "step") {
      const key = stepKey(node, stepKeys);
      stepKeys.add(key);
      model.steps.push({ key, line: node.lines[0] ?? 0, plainText: squeeze(textOf(node, INGREDIENTS)), operations: [] });
      next = { step: model.steps.length - 1, operation: false };
    } else if (node.tag === "op") {
      const key = operationKey(node.attributes);
      model.operations.push({
        key,
        label: attr(node, "do"),
        ...readInputs(node, model.operations.at(-1)?.key ?? null),
        step: inside.step,
        nested: inside.operation,
      });
      if (inside.step !== null) model.steps[inside.step]?.operations.push(key);
      next = { step: inside.step, operation: true };
    }
    for (const child of node.children) visit(child, next);
  };
  // Comments are dropped, as they are when the body renders.
  // eslint-disable-next-line import-x/no-named-as-default-member -- named import fails under Node ESM; default-member access is the runtime-correct form for this CJS module
  const { Tokenizer, parse } = Markdoc;
  visit(parse(new Tokenizer({ allowComments: true }).tokenize(body)), { step: null, operation: false });
  return model;
}
