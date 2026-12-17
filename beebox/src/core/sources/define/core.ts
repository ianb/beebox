/**
 * `defineSource`: how a recipe is written. A recipe is a definition (its
 * defaults, a params schema and a `run` function) that knows nothing about
 * the store: it reads the site through `ctx` and returns one run result.
 * A built-in recipe is a definition run in this process; a trick calls
 * `defineSource` (`trick.ts`) with the same shape. See plan:web-data-sources
 * (Track C).
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { z } from "zod";
import type { RecipeRequest, RecipeRun } from "../recipe.js";
import type { Coverage, FileRef, KeepRecord, RunFailure, RunOk, RunResult, SourceRecord, Warning } from "../result.js";
import { makeFetcher, type FetchOptions, type FetchOutcome, type RetryPolicy, type Transport } from "./fetch.js";
import { makeRender, type Renderer, type RenderOptions } from "./render.js";

export interface OkOptions {
  coverage?: Coverage;
  cursor?: string;
  account?: string;
  finished?: { reason: string };
}

export interface SourceContext<P> {
  params: P;
  /** What the previous successful run returned as its cursor. */
  cursor: string | undefined;
  /**
   * The time of this run, ISO 8601. Use it for "today" (a URL that asks for
   * events after today, an age in days), not `new Date()`: a fixture case
   * states this time, so the case asks for the same URL every day.
   */
  now: string;
  fetch(url: string, opts?: FetchOptions): Promise<FetchOutcome>;
  /**
   * The page after its scripts ran, read in the box's page reader (a browser
   * with no logins). Slower than `fetch`: use it only for a page whose
   * content `fetch` does not return. The recipe declares `uses: ["browser"]`.
   */
  render(url: string, opts?: RenderOptions): Promise<FetchOutcome>;
  /** The stored fingerprint for an id: `undefined` when the store does not hold the id, `null` when it holds it with no fingerprint. */
  known(id: string): string | null | undefined;
  /** "Seen again, not re-read": the stored data stands. Use it to skip work on an unchanged item. */
  keep(id: string, target?: string): KeepRecord;
  /** Store a fetched file by content hash; put the returned ref in a record's `files`. */
  saveFile(bytes: Uint8Array, name: string): Promise<FileRef>;
  ok(records: SourceRecord[], opts?: OkOptions): RunOk;
  /** The site answered that nothing changed (a 304, an equal fingerprint): nothing was read. */
  unchanged(opts?: Pick<OkOptions, "account">): RunOk;
  fail(failure: RunFailure): RunFailure;
  warn(code: string, message: string): void;
}

export interface SourceDefinition<P> {
  /** The record schema name, when the source card names none. */
  schema?: string;
  returns?: "recent" | "full-set";
  /** `["browser"]` for a recipe that calls `ctx.render`. */
  uses?: "browser"[];
  params: z.ZodType<P>;
  run(ctx: SourceContext<P>): Promise<RunResult>;
}

export class RecipeParamsError extends Error {
  constructor(source: string, detail: string) {
    super(`source "${source}": its params do not match the recipe: ${detail}`);
    this.name = "RecipeParamsError";
  }
}

/** A recipe called `ctx.render` without declaring it. */
class RenderNotDeclaredError extends Error {
  constructor() {
    super('ctx.render needs uses: ["browser"] in the defineSource call, beside params and run');
    this.name = "RenderNotDeclaredError";
  }
}

const noRenderer: Renderer = () => Promise.reject(new RenderNotDeclaredError());

function contextFor<P>(request: RecipeRequest, { params, fetch, render }: { params: P } & Pick<SourceContext<P>, "fetch" | "render">): { ctx: SourceContext<P>; warnings: Warning[] } {
  const warnings: Warning[] = [];
  const withWarnings = (result: RunOk): RunOk => ({ ...result, warnings: [...result.warnings, ...warnings] });
  const ctx: SourceContext<P> = {
    params,
    cursor: request.cursor,
    now: request.now,
    fetch,
    render,
    known: (id) => (Object.hasOwn(request.known, id) ? request.known[id] : undefined),
    keep: (id, target) => (target === undefined ? { id, keep: true } : { id, keep: true, target }),
    saveFile: async (bytes, name) => {
      const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
      await fs.mkdir(request.filesDir, { recursive: true });
      await fs.writeFile(path.join(request.filesDir, `${hash}${path.extname(name)}`), bytes);
      return { name, hash };
    },
    ok: (records, opts) => withWarnings({ kind: "ok", records, coverage: opts?.coverage ?? "complete", warnings: [], ...withoutCoverage(opts) }),
    unchanged: (opts) => withWarnings({ kind: "ok", records: [], coverage: "complete", warnings: [], unchanged: true, ...opts }),
    fail: (failure) => failure,
    warn: (code, message) => { warnings.push({ code, message }); },
  };
  return { ctx, warnings };
}

function withoutCoverage(opts: OkOptions | undefined): Omit<OkOptions, "coverage"> {
  if (opts === undefined) return {};
  const { coverage: _coverage, ...rest } = opts;
  return rest;
}

export interface DefinitionInput {
  request: RecipeRequest;
  transport: Transport;
  /** How a failed fetch is tried again; given only for the network. */
  retry?: RetryPolicy | undefined;
  renderer?: Renderer;
}

/** Run a definition for one request. The result is not yet validated; the runner does that. */
export async function runDefinition<P>(definition: SourceDefinition<P>, { request, transport, retry, renderer }: DefinitionInput): Promise<RecipeRun> {
  const params = definition.params.safeParse(request.params);
  if (!params.success) throw new RecipeParamsError(request.source, params.error.message);
  const fetcher = makeFetcher({ transport, http: request.http, retry });
  // A built-in recipe is given no renderer: none of them reads a page that needs one.
  const rendered = makeRender(renderer ?? noRenderer);
  const render: SourceContext<P>["render"] = (url, opts) => {
    if (definition.uses?.includes("browser") !== true) throw new RenderNotDeclaredError();
    return rendered(url, opts);
  };
  const { ctx } = contextFor(request, { params: params.data, fetch: fetcher.fetch, render });
  const result = await definition.run(ctx);
  return {
    defaults: {
      ...(definition.schema === undefined ? {} : { schema: definition.schema }),
      ...(definition.returns === undefined ? {} : { returns: definition.returns }),
      ...(definition.uses === undefined ? {} : { uses: definition.uses }),
    },
    result,
    http: fetcher.http,
  };
}
