/**
 * The built-in recipes: the ones a source card can name with no box code.
 * See plan:web-data-sources (Track D).
 */

import type { SourceDefinition } from "./define/core.js";

/** A built-in recipe, with its params type erased: `runDefinition` validates the params. */
export type BuiltinRecipe = SourceDefinition<never> & { name: string };

const builtinRecipes: readonly BuiltinRecipe[] = [];

export function builtinRecipe(name: string): BuiltinRecipe | undefined {
  return builtinRecipes.find((recipe) => recipe.name === name);
}

export function builtinRecipeNames(): string[] {
  return builtinRecipes.map((recipe) => recipe.name);
}
