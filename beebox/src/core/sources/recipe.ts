/**
 * The boundary between the runner and a recipe. The runner hands a recipe a
 * request and gets back the recipe's defaults and its raw result; it does not
 * care whether the recipe ran in this process (a built-in) or as a trick.
 * See plan:web-data-sources (Track C).
 */

export interface RecipeDefaults {
  /** The record schema name used when the source card names none. */
  schema?: string;
  returns?: "recent" | "full-set";
  uses?: string[];
}

/** Validators a host remembered for a URL, for a conditional request. */
export type HttpCache = Record<string, { etag?: string | undefined; lastModified?: string | undefined }>;

export interface RecipeRequest {
  boxRoot: string;
  source: string;
  recipe: string;
  params: Record<string, unknown>;
  cursor?: string;
  /** Stored record ids, each with its fingerprint when it has one. */
  known: Record<string, string | null>;
  http: HttpCache;
  /** Where `saveFile` writes fetched files, by content hash. */
  filesDir: string;
  /** The time of the run, ISO 8601: the box's clock, or the time a fixture case states. */
  now: string;
}

export interface RecipeRun {
  defaults: RecipeDefaults;
  /** Not yet validated: the runner parses it. */
  result: unknown;
  http?: HttpCache;
}

export type LaunchRecipe = (request: RecipeRequest) => Promise<RecipeRun>;
