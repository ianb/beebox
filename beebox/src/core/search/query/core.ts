/**
 * The search query layer over the lazily-refreshed index: kind validation
 * (fail before the refresh side effect), boosted full-text search, path
 * filtering, and bounded results with a narrowing hint.
 */

import { count, getByID, search, type TypedDocument } from "@orama/orama";
import { getSearchableTypes } from "../../../schemas.js";
import { invariant } from "../../../shared/invariant.js";
import { resolveSecret, type SecretRead } from "../../secrets/resolve.js";
import { routeVia } from "../../openrouter.js";
import {
  createEmbeddingsService,
  EmbeddingsError,
  type EmbeddingsService,
} from "../../../services/openai-embeddings.js";
import { openSearchIndex, type OpenSearchIndexOptions } from "../refresh/core.js";
import type { SearchIndex } from "../store/core.js";
import { loadSearchConfig } from "../../box/config.js";
import { applyAreas, buildAreaFilter, needsFullFetch } from "../areas.js";
import { generateExcerpt } from "./excerpt.js";
import { cardDocId, ENGINE_DOC_KIND, MARKDOWN_KIND, type SearchDoc } from "../extract/core.js";

/**
 * The box's general OpenAI key (the `openai` store entry at `server` access),
 * or null. It is separate from `openai-thinking` (`core/openai-thinking-key.ts`):
 * a transcription key is not consent to pay for embeddings.
 */
export async function getOpenAiEmbeddingsKey(boxRoot: string, read?: SecretRead): Promise<string | null> {
  const resolved = await resolveSecret({
    boxRoot,
    name: "openai",
    purpose: "embeddings",
    access: "server",
    ...(read?.observe !== undefined && { observe: read.observe }),
  });
  if (!resolved.ok) return null;
  if (resolved.value.suspect) {
    console.warn("[search] the stored OpenAI key last failed a probe — it may be expired.");
  }
  return resolved.value.value;
}

/** Search-time field weights: `contains` is the prime retrieval field. */
const BOOST = { contains: 3, title: 2 } as const;

/**
 * Vector-half cosine cutoff for hybrid search. Orama's 0.8 default filters
 * out nearly every real OpenAI-embedding match, which would make the vector
 * half silently contribute nothing. Validated July 2026 (real
 * text-embedding-3-small@512, 20-card corpus, 12 vocabulary-mismatch
 * queries — see plan:semantic-search § Rollout): query↔target
 * `contains` cosines ran 0.467-0.682, off-target median 0.161 / max 0.470,
 * so 0.35 passes every true match with margin while excluding most noise.
 * Hybrid ranked the intended card top-1 on 10/12 conceptual queries vs
 * text-only's 3/12. Fusion weights stay at Orama's 0.5/0.5 default (we
 * deliberately do NOT pass `hybridWeights`).
 */
const SIMILARITY = 0.35;

const DEFAULT_LIMIT = 10;

/** Full-text properties searched (the text half of hybrid, and the text mode). */
const TEXT_PROPERTIES = ["title", "contains", "content"] as const;

/** An unknown --kind value; carries the valid set for the error message. */
export class UnknownKindError extends Error {
  readonly kind: string;
  readonly validKinds: string[];
  constructor(kind: string, validKinds: string[]) {
    super(`unknown kind "${kind}" — valid kinds: ${validKinds.join(", ")}`);
    this.name = "UnknownKindError";
    this.kind = kind;
    this.validKinds = validKinds;
  }
}

export interface SearchHit {
  path: string;
  fragment: string;
  kind: string;
  title: string;
  contains: string;
  excerpt: string;
  score: number;
}

/**
 * Explicit `--mode hybrid` when hybrid ranking can't run — no key configured,
 * or the corpus isn't fully embedded yet. `detail` is built by the caller from
 * structured data (never a literal) and names the fix, so the CLI can surface
 * it verbatim.
 */
export class HybridUnavailableError extends Error {
  constructor(detail: string) {
    super(`hybrid search unavailable: ${detail}`);
    this.name = "HybridUnavailableError";
  }
}

export { UnknownAreaError } from "../areas.js";

export interface SearchBoxResult {
  results: SearchHit[];
  total: number;
  /** Matches that default search held back, per configured area (`search.areas`). Empty when none. */
  heldBack: { area: string; count: number }[];
  truncated: boolean;
  hint?: string;
  warnings: string[];
  /** True when the index lock was contended and results may be slightly stale. */
  stale: boolean;
  /** Which ranking answered: hybrid (BM25 + vector fused) or text-only. */
  searchMode: "hybrid" | "text";
  /** True when a configured embedder holds a current vector for every card. */
  embeddingsReady: boolean;
}

export interface SearchBoxOptions {
  query: string;
  /** Restrict to these card types (validated against the searchable set). */
  kinds?: string[];
  /** Restrict to paths starting with this box-relative prefix. */
  pathPrefix?: string;
  /** Restrict to paths starting with any of these box-relative prefixes. */
  pathPrefixes?: string[];
  /**
   * A configured search area (`search.areas` in `_config/box.json`) to search
   * alone, or `all` to hold nothing back. Omitted: configured areas and
   * `_tmp/` are held back and counted in `heldBack`.
   */
  area?: string | undefined;
  limit?: number;
  rebuild?: boolean;
  onProgress?: OpenSearchIndexOptions["onProgress"];
  /**
   * Injected embeddings service (tests pass the fake). When absent,
   * searchBox resolves the box's key itself and builds the real service when
   * one is configured.
   */
  embeddings?: EmbeddingsService | undefined;
  /**
   * `text` forces full-text ranking (offline, deterministic); `hybrid` forces
   * semantic ranking and fails loudly when it can't run; omitted = auto
   * (hybrid when a service is configured and the corpus is fully embedded).
   */
  mode?: "text" | "hybrid" | undefined;
  lockRetries?: number;
  lockRetryMs?: number;
}

export async function searchBox(
  boxRoot: string,
  options: SearchBoxOptions
): Promise<SearchBoxResult> {
  const { query, kinds, pathPrefix, mode } = options;
  const limit = options.limit ?? DEFAULT_LIMIT;

  // Validate kinds before the refresh touches anything on disk.
  await validateKinds(boxRoot, kinds);

  // Same for the area: an unknown name must fail before the refresh.
  const searchConfig = await loadSearchConfig(boxRoot);
  const prefixes = options.pathPrefixes ?? (pathPrefix === undefined ? undefined : [pathPrefix]);
  const areaFilter = buildAreaFilter({
    area: options.area,
    config: searchConfig,
    callerPrefixes: prefixes ?? [],
    configWarning: searchConfig.warning,
  });

  // Resolve the embeddings service: the injected one, or one built from the
  // box's configured key. `--mode text` skips ALL of this: no key resolution,
  // no service into the refresh — text mode is offline and deterministic, so
  // it never makes a paid call and keeps working with no key configured.
  let service = mode === "text" ? undefined : options.embeddings;
  if (service === undefined && mode !== "text") {
    const route = await routeVia({
      boxRoot,
      purpose: "embeddings",
      directKey: () => getOpenAiEmbeddingsKey(boxRoot),
    });
    if (route !== null) service = createEmbeddingsService(route);
  }

  const openOpts: OpenSearchIndexOptions = {};
  if (options.rebuild !== undefined) openOpts.rebuild = options.rebuild;
  if (options.onProgress !== undefined) openOpts.onProgress = options.onProgress;
  if (options.lockRetries !== undefined) openOpts.lockRetries = options.lockRetries;
  if (options.lockRetryMs !== undefined) openOpts.lockRetryMs = options.lockRetryMs;
  if (service !== undefined) openOpts.embeddings = service;
  const { db, warnings, stale, embeddingsReady } = await openSearchIndex(boxRoot, openOpts);
  if (searchConfig.warning !== null) warnings.push(searchConfig.warning);

  // Decide the ranking and, when hybrid, embed the query. Orama throws a raw
  // TypeError if `mode: "hybrid"` runs without a vector, so the branch is
  // explicit: a query vector is built only when hybrid actually applies.
  const { searchMode, queryVector } = await resolveRanking({
    mode,
    query,
    service,
    embeddingsReady,
    warnings,
  });

  const where =
    kinds !== undefined && kinds.length > 0 ? { where: { kind: { in: kinds } } } : {};
  // A filter or weight can drop or reorder any hit, so it needs every match,
  // not the top `limit`.
  const fetchAll = prefixes !== undefined || needsFullFetch({ area: options.area, config: searchConfig });
  const fetchLimit = fetchAll ? Math.max(1, count(db)) : limit;
  const raw = await runSearch(db, { searchMode, queryVector, query, fetchLimit, where });

  const matches = prefixes === undefined
    ? raw.hits
    : raw.hits.filter((h) => matchesPrefix(hitDoc(h).path, prefixes));
  const { kept, heldBack } = applyAreas({
    items: matches,
    filter: areaFilter,
    config: searchConfig,
    describe: (h) => ({ path: hitDoc(h).path, kind: hitDoc(h).kind, score: h.score }),
  });
  const total = fetchAll ? kept.length : raw.count;
  kept.sort((a, b) => {
    const aContent = hitDoc(a.item).path.startsWith("_content/") ? 1 : 0;
    const bContent = hitDoc(b.item).path.startsWith("_content/") ? 1 : 0;
    return bContent - aContent || b.score - a.score;
  });

  const results = kept.slice(0, limit).map(({ item, score }): SearchHit => {
    const doc = hitDoc(item);
    // A section is indexed with its own text only; it is shown under its
    // card's title, and its preview is that text, not the card's summary.
    const card = doc.fragment === "" ? doc : getByID(db, cardDocId(doc.path));
    return {
      path: doc.path,
      fragment: doc.fragment,
      kind: doc.kind,
      title: card?.title ?? "",
      contains: card?.contains ?? "",
      excerpt: generateExcerpt(doc.fragment === "" && doc.contains !== "" ? doc.contains : doc.content, query),
      score,
    };
  });

  const truncated = total > results.length;
  const result: SearchBoxResult = {
    results,
    total,
    heldBack,
    truncated,
    warnings,
    stale,
    searchMode,
    embeddingsReady,
  };
  if (truncated) {
    result.hint = "narrow with --kind <type> or --path <prefix>, or raise --limit";
  }
  return result;
}

/** Throws UnknownKindError for a kind that no card type, markdown, or engine doc has. */
async function validateKinds(boxRoot: string, kinds: string[] | undefined): Promise<void> {
  if (kinds === undefined || kinds.length === 0) return;
  const valid = [...(await getSearchableTypes(boxRoot)), MARKDOWN_KIND, ENGINE_DOC_KIND];
  for (const kind of kinds) {
    if (!valid.includes(kind)) throw new UnknownKindError(kind, valid.toSorted());
  }
}

/** Whether a path starts with any of the caller's prefixes (a plain string prefix). */
function matchesPrefix(path: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => path.startsWith(prefix));
}

/** One Orama query: hybrid when a query vector exists, else text. */
async function runSearch(
  db: SearchIndex,
  { searchMode, queryVector, query, fetchLimit, where }: {
    searchMode: "hybrid" | "text";
    queryVector: number[] | undefined;
    query: string;
    fetchLimit: number;
    where: { where?: { kind: { in: string[] } } };
  }
) {
  return searchMode === "hybrid" && queryVector !== undefined
    ? search(db, {
        mode: "hybrid",
        term: query,
        vector: { value: queryVector, property: "embedding" },
        similarity: SIMILARITY,
        properties: [...TEXT_PROPERTIES],
        boost: BOOST,
        limit: fetchLimit,
        ...where,
      })
    : search(db, {
        term: query,
        properties: [...TEXT_PROPERTIES],
        boost: BOOST,
        limit: fetchLimit,
        ...where,
      });
}

/**
 * Choose text vs hybrid ranking and, for hybrid, embed the query.
 *
 * - `text`: always full-text, no embed call, no vector warnings.
 * - `hybrid` (explicit): the user wants vector ranking or an explanation, never
 *   a silent text fallback — throw HybridUnavailableError when it can't run, and
 *   let a query-embed EmbeddingsError propagate.
 * - auto (omitted): hybrid when a service is configured AND the corpus is fully
 *   embedded; a query-embed failure warns and falls back to text; a configured
 *   but not-ready service adds one warning (unless the refresh already warned
 *   about embeddings); no service falls back silently (the designed normal).
 */
async function resolveRanking({
  mode,
  query,
  service,
  embeddingsReady,
  warnings,
}: {
  mode: "text" | "hybrid" | undefined;
  query: string;
  service: EmbeddingsService | undefined;
  embeddingsReady: boolean;
  warnings: string[];
}): Promise<{ searchMode: "hybrid" | "text"; queryVector: number[] | undefined }> {
  if (mode === "text") return { searchMode: "text", queryVector: undefined };

  if (mode === "hybrid") {
    if (service === undefined) {
      const noKeyDetail =
        'no embeddings key configured — ask the boxholder to grant the "openrouter" or "openai" ' +
        "secret to this box, or search with --mode text";
      throw new HybridUnavailableError(noKeyDetail);
    }
    if (!embeddingsReady) {
      // Surface the refresh-side cause (401, timeout, …) when there is one —
      // the generic message alone would swallow the actionable warning.
      const cause = warnings.find(isEmbeddingsWarning);
      const notReadyDetail =
        cause !== undefined
          ? `semantic index not ready (${cause}); retry, or search with --mode text`
          : "semantic index not ready; run bbx search again after embedding completes, " +
            "or search with --mode text";
      throw new HybridUnavailableError(notReadyDetail);
    }
    const queryVector = await embedQuery(service, query); // EmbeddingsError propagates
    return { searchMode: "hybrid", queryVector };
  }

  // auto
  if (service !== undefined && embeddingsReady) {
    try {
      const queryVector = await embedQuery(service, query);
      return { searchMode: "hybrid", queryVector };
    } catch (e) {
      if (!(e instanceof EmbeddingsError)) throw e;
      warnings.push(`query embedding failed (${e.message}) — results are text-ranked`);
      return { searchMode: "text", queryVector: undefined };
    }
  }
  if (service !== undefined && !embeddingsReady && !warnings.some(isEmbeddingsWarning)) {
    warnings.push("semantic index not ready — results are text-ranked");
  }
  return { searchMode: "text", queryVector: undefined };
}

/** Embed a single query string; asserts the service returned one vector. */
async function embedQuery(service: EmbeddingsService, query: string): Promise<number[]> {
  const vectors = await service.embed([query]);
  const vector = vectors[0];
  invariant(vector !== undefined, "embed([query]) returned no vector");
  return vector;
}

/** Whether the refresh already surfaced an embeddings-related warning. */
function isEmbeddingsWarning(warning: string): boolean {
  return warning.includes("embeddings") || warning.includes("semantic");
}

/**
 * Orama types a hit's document from the index schema (`TypedDocument`), which
 * widens the `enum`-typed `kind` field to `string | number` (Orama's enum
 * schema type covers both). Every doc in this index was inserted as a
 * SearchDoc (extract.ts) with a string `kind` and a string `id` (Orama's own
 * id type is `string | number`), so the `typeof` guards below are real
 * narrowing, not casts, and the rest of the fields already line up.
 */
function hitDoc(hit: { document: TypedDocument<SearchIndex> }): SearchDoc {
  const doc = hit.document;
  return {
    id: typeof doc.id === "string" ? doc.id : String(doc.id),
    path: doc.path,
    fragment: doc.fragment,
    kind: typeof doc.kind === "string" ? doc.kind : String(doc.kind),
    title: doc.title,
    contains: doc.contains,
    content: doc.content,
    contentHash: doc.contentHash,
    embedding: doc.embedding,
  };
}
