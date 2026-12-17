/**
 * Launching a recipe by name: a built-in runs in this process, anything else
 * is a trick, started by the launcher the CLI supplies. See
 * plan:web-data-sources (Track C).
 */

import { NETWORK_RETRY, networkTransport, type Transport } from "./define/fetch.js";
import type { LaunchRecipe, RecipeRequest, RecipeRun } from "./recipe.js";
import { builtinRecipe } from "./recipes.js";

export interface LauncherDeps {
  /** Run the trick named `request.recipe`; rejects when there is no such trick. */
  launchTrick: (request: RecipeRequest) => Promise<RecipeRun>;
  /** The transport for built-in recipes; the network unless a test or fixture run replaces it. */
  transport?: Transport;
}

export function makeLauncher({ launchTrick, transport }: LauncherDeps): LaunchRecipe {
  return (request) => {
    const builtin = builtinRecipe(request.recipe);
    if (builtin === undefined) return launchTrick(request);
    return builtin.run(transport === undefined ? { request, transport: networkTransport, retry: NETWORK_RETRY } : { request, transport });
  };
}
