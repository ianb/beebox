/**
 * Launching a recipe by name: a built-in runs in this process, anything else
 * is a trick. See plan:web-data-sources (Track C).
 */

import type { LaunchRecipe } from "./recipe.js";

export class UnknownRecipeError extends Error {
  constructor(recipe: string) {
    super(`no recipe named "${recipe}": not a built-in and no trick directory src/tricks/scripts/${recipe}/`);
    this.name = "UnknownRecipeError";
  }
}

export const launchRecipe: LaunchRecipe = (request) => Promise.reject(new UnknownRecipeError(request.recipe));
