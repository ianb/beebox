/**
 * The built-in recipes: the ones a source card can name with no box code.
 * See plan:web-data-sources (Track D).
 */

import { runDefinition, type SourceDefinition } from "./define/core.js";
import type { Transport } from "./define/fetch.js";
import type { RecipeRequest, RecipeRun } from "./recipe.js";
import { feedRecipe } from "./recipes/feed.js";

export interface BuiltinRecipe {
  name: string;
  run(input: { request: RecipeRequest; transport: Transport }): Promise<RecipeRun>;
}

/** Close over the recipe's params type, so the registry holds one shape. */
function builtin<P>(recipe: SourceDefinition<P> & { name: string }): BuiltinRecipe {
  return { name: recipe.name, run: (input) => runDefinition(recipe, input) };
}

const builtinRecipes: readonly BuiltinRecipe[] = [builtin(feedRecipe)];

export function builtinRecipe(name: string): BuiltinRecipe | undefined {
  return builtinRecipes.find((recipe) => recipe.name === name);
}

export function builtinRecipeNames(): string[] {
  return builtinRecipes.map((recipe) => recipe.name);
}
