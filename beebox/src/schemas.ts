/**
 * Central schema registration.
 *
 * All card schemas are registered here and exported for use
 * by the CardLoader factory. Box-local schemas are loaded dynamically at
 * runtime from the box's schemas dir — `src/schemas/` at the package root
 * (see `boxCodePaths` in `../lib/box-shape.js`).
 */

import { pathToFileURL } from "node:url";
import { readSchemaSources, SchemasDirUnreadableError, type SchemaSource } from "./lib/box-schema-sources.js";
import { errorMessage } from "./shared/error-guards.js";
import { isRecord } from "./shared/is-record.js";
import { type CardSchema } from "./exports/cards.js";
import { setSchemaLoadFailures, type SchemaLoadFailure } from "./schema-load-status.js";
import { DashboardSchema } from "./schemas/dashboard.js";
import { SettingsSchema } from "./schemas/settings.js";
import { BrowseSchema } from "./schemas/browse.js";
import { QuestionsSchema } from "./schemas/questions.js";
import { LandmarksSchema } from "./schemas/landmarks.js";
import { HistorySchema } from "./schemas/history.js";
import { InventorySchema } from "./schemas/inventory.js";
import { AdminSchema } from "./schemas/admin.js";
import { SearchSchema } from "./schemas/search.js";
import { QuestionSchema } from "./schemas/question.js";
import { ProcedureSchema } from "./schemas/procedure.js";
import { ProcedureRunSchema } from "./schemas/procedure-run.js";
import { ImageSchema } from "./schemas/image/schema.js";
import { AudioSchema } from "./schemas/audio.js";
import { FileSchema } from "./schemas/file.js";
import { PdfSchema } from "./schemas/pdf.js";
import { CaptureSessionSchema } from "./schemas/capture-session.js";
import { RecordSchema } from "./schemas/record.js";
import { EmailThreadSchema } from "./schemas/email-thread.js";
import { CalendarSchema } from "./schemas/calendar.js";
import { EmailMessageSchema } from "./schemas/email-message.js";
import { EmailOutboundSchema } from "./schemas/email-outbound.js";
import { IntakeJobSchema } from "./schemas/intake-job.js";
import { GuideSchema } from "./schemas/guide/schema.js";
import { ScheduledScriptSchema } from "./schemas/scheduled-script/schema.js";
import { JudgmentSchema } from "./schemas/judgment/schema.js";
import { PublicationSchema } from "./schemas/publication.js";
import { ChatSchema } from "./schemas/chat.js";
import { ChatThreadSchema } from "./schemas/chat-thread.js";
import { ContainsBackfillJobSchema } from "./schemas/contains-backfill-job.js";
import { TodoReviewJobSchema } from "./schemas/todo-review-job.js";
import { PersonalitySchema } from "./schemas/personality/schema.js";
import { QuestionFollowupJobSchema } from "./schemas/question-followup-job.js";
import { TodoViewSchema } from "./schemas/todo-view.js";
import { TourSchema } from "./schemas/tour.js";
import { BriefingSchema } from "./schemas/briefing.js";
import { PersonSchema } from "./schemas/person.js";
import { PlaceSchema } from "./schemas/place.js";
import { GsheetSchema } from "./schemas/gsheet.js";
import { DocSchema } from "./schemas/doc.js";
import { GdocSchema } from "./schemas/gdoc.js";
import { GfolderSchema } from "./schemas/gfolder.js";
import { GlinkSchema } from "./schemas/glink.js";
import { CommentarySchema } from "./schemas/commentary.js";
import { WebpageSchema } from "./schemas/webpage.js";
import { LandmarkSchema } from "./schemas/landmark.js";
import { NavSchema } from "./schemas/nav.js";
import { ViewSchema } from "./schemas/view.js";
import { FigureSchema } from "./schemas/figure.js";
import { TabArrangementSchema } from "./schemas/tab-arrangement.js";
import { SourceSchema } from "./schemas/source/schema.js";
import { registerBoxTemplate, unregisterBoxTemplates, type TemplateDefinition } from "./templates-registry.js";
import { defineRegistry } from "./shared/registry.js";

/**
 * Markdown-frontmatter card schemas. Loaded into a Map<type, CardSchema> by
 * createCardSchemaMap below.
 *
 * Order is presentational: the agent guide's CARD_TYPES catalogue renders
 * groups (by each schema's `category`) in this order, so within each category
 * the everyday, most-reached-for types come first.
 */
export const cardSchemas = defineRegistry<CardSchema>({
  directory: "./schemas", entry: "schema", key: (schema) => schema.type,
  ordered: true, // order drives the agent guide's CARD_TYPES catalogue
  members: [
    DashboardSchema,
    SettingsSchema,
    BrowseSchema,
    QuestionsSchema,
    LandmarksSchema,
    HistorySchema,
    InventorySchema,
    AdminSchema,
    SearchSchema,
    // authored — everyday recording types first
    DocSchema,
    RecordSchema,
    PersonSchema,
    PlaceSchema,
    TodoViewSchema,
    TourSchema,
    QuestionSchema,
    CommentarySchema,
    BriefingSchema,
    GuideSchema,
    PersonalitySchema,
    LandmarkSchema,
    NavSchema,
    ViewSchema,
    ProcedureSchema,
    ScheduledScriptSchema,
    SourceSchema,
    JudgmentSchema,
    EmailOutboundSchema,
    FigureSchema,
    // synced & captured
    EmailThreadSchema,
    CalendarSchema,
    EmailMessageSchema,
    PublicationSchema,
    GdocSchema,
    GsheetSchema,
    GfolderSchema,
    GlinkSchema,
    WebpageSchema,
    TabArrangementSchema,
    CaptureSessionSchema,
    ImageSchema,
    AudioSchema,
    FileSchema,
    PdfSchema,
    // system bookkeeping
    IntakeJobSchema,
    ContainsBackfillJobSchema,
    TodoReviewJobSchema,
    QuestionFollowupJobSchema,
    ProcedureRunSchema,
    ChatSchema,
    ChatThreadSchema,
  ],
});

/**
 * Box-local schemas, segregated by format. A box's `src/schemas/*.ts`
 * files default-export a frontmatter `cardSchema()`.
 */
export interface BoxSchemas {
  /** Frontmatter card schemas (CardSchema, keyed by `.type`). */
  cardSchemas: CardSchema[];
}

/**
 * Per-file load bookkeeping, keyed by absolute path within a boxRoot's record
 * map. The `hash` lets a rebuild detect that an existing file changed (and so
 * must be re-imported under a fresh `?v=` URL — Node permanently caches
 * `import()` by URL); `card`/`template` are the last *good* load, reused both
 * for unchanged files (no re-import) and as keep-last-good when a re-import
 * fails (a broken mid-edit save never blanks a working type).
 */
interface SchemaFileRecord {
  hash: string;
  card: CardSchema;
  template: TemplateDefinition | undefined;
}

/**
 * Two-layer state:
 * - `boxSchemaCache`: the assembled snapshot the ~24 callers read. Dropped by
 *   `invalidateBoxSchemas` (e.g. on a watcher event); rebuilt on next call.
 * - `boxFileRecords`: persistent per-file bookkeeping that survives
 *   invalidation. Clearing it would make every edited file look never-seen and
 *   re-import the bare (stale) URL — so invalidation MUST NOT touch it.
 * - `inFlightRebuild`: single-flight, so N concurrent callers after an
 *   invalidation share one rebuild instead of racing N imports.
 */
const boxSchemaCache = new Map<string, BoxSchemas>();
const boxFileRecords = new Map<string, Map<string, SchemaFileRecord>>();
/**
 * File name → content hash of every schema file the last rebuild tried, failed
 * ones included, so `recheckSchemaFiles` can tell a file that changed since.
 */
const triedHashes = new Map<string, Map<string, string>>();
const inFlightRebuild = new Map<string, Promise<BoxSchemas>>();
/**
 * Bumped on every invalidation. A rebuild captures the epoch before it starts
 * and only caches its result if the epoch is unchanged when it finishes —
 * otherwise an edit that landed mid-rebuild would be lost (the rebuild would
 * cache a snapshot predating it, and with no later event hot-reload stays
 * stale). On a mismatch the rebuild simply runs again.
 */
const dirtyEpoch = new Map<string, number>();

/**
 * Drop a box's assembled schema snapshot so the next `loadBoxSchemas` rebuilds
 * it from disk. Deliberately preserves `boxFileRecords` (the hash/last-good
 * state the cache-bust relies on). Call this when `src/schemas/` changes.
 */
export function invalidateBoxSchemas(boxRoot: string): void {
  boxSchemaCache.delete(boxRoot);
  dirtyEpoch.set(boxRoot, (dirtyEpoch.get(boxRoot) ?? 0) + 1);
}

/**
 * Load box-local schemas from src/schemas/*.ts.
 *
 * Each file should default-export a frontmatter `cardSchema()`. Optionally it
 * can also export a `template` (TemplateDefinition) for `bbx create`.
 *
 * Errors in individual files are logged as warnings, not fatal.
 */
export async function loadBoxSchemas(boxRoot: string): Promise<BoxSchemas> {
  const cached = boxSchemaCache.get(boxRoot);
  if (cached) {
    recheckSchemaFiles(boxRoot, cached);
    return cached;
  }

  const pending = inFlightRebuild.get(boxRoot);
  if (pending) return pending;

  const promise = rebuildUntilStable(boxRoot);
  inFlightRebuild.set(boxRoot, promise);
  try {
    return await promise;
  } finally {
    inFlightRebuild.delete(boxRoot);
  }
}

/** How often a cached snapshot is compared with the files, at most. */
const RECHECK_MS = 5000;
const lastRecheck = new Map<string, number>();

/**
 * Compare the snapshot being served with the files on disk, in the background,
 * and drop it when they differ. The schema watcher normally does this within a
 * moment of an edit; this covers an edit it missed, and a `src/schemas/`
 * directory made or replaced after it started, which it cannot see. Without it
 * a server kept old schemas until a restart and nothing said so
 * (issues/closed/bugs/2026-12-21-server-schema-staleness-invisible-to-agents.md).
 */
function recheckSchemaFiles(boxRoot: string, served: BoxSchemas): void {
  const now = performance.now();
  if (now - (lastRecheck.get(boxRoot) ?? -Infinity) < RECHECK_MS) return;
  lastRecheck.set(boxRoot, now);
  void (async () => {
    const tried = triedHashes.get(boxRoot) ?? new Map<string, string>();
    const onDisk = await readSchemaSources(boxRoot);
    // Rebuilt or dropped while the files were read: this comparison is out of date.
    if (boxSchemaCache.get(boxRoot) !== served) return;
    const names = new Set([...tried.keys(), ...onDisk.keys()]);
    const changed = [...names].filter((name) => tried.get(name) !== onDisk.get(name)?.hash);
    if (changed.length === 0) return;
    console.warn(`[box-schemas] ${changed.join(", ")} changed on disk and the schema watcher did not reload; reloading`);
    invalidateBoxSchemas(boxRoot);
  })().catch((e: unknown) => {
    // The snapshot stays; the next rebuild meets the same problem and reports it to its caller.
    console.warn(`[box-schemas] could not compare the loaded schemas with the files: ${errorMessage(e)}`);
  });
}

/**
 * Rebuild, re-running if an invalidation landed mid-rebuild (see `dirtyEpoch`).
 * The epoch check and the cache write are synchronous (no await between them),
 * so an invalidation can't interleave to leave a stale snapshot cached.
 */
async function rebuildUntilStable(boxRoot: string): Promise<BoxSchemas> {
  for (;;) {
    const epoch = dirtyEpoch.get(boxRoot) ?? 0;
    const result = await rebuildBoxSchemas(boxRoot);
    if ((dirtyEpoch.get(boxRoot) ?? 0) === epoch) {
      boxSchemaCache.set(boxRoot, result);
      return result;
    }
  }
}

async function rebuildBoxSchemas(boxRoot: string): Promise<BoxSchemas> {
  const empty: BoxSchemas = { cardSchemas: [] };
  // This box has no box-local schemas (no box, no schemas dir, or empty dir):
  // clear its records/failures and return the empty set.
  const noBoxSchemas = (): BoxSchemas => {
    boxFileRecords.delete(boxRoot);
    setSchemaLoadFailures(boxRoot, []);
    return empty;
  };

  let sources: Map<string, SchemaSource>;
  try {
    sources = await readSchemaSources(boxRoot);
  } catch (e) {
    if (!(e instanceof SchemasDirUnreadableError)) throw e;
    // Keep serving the last good schemas and their templates. No directory
    // listing equals this mark, so the first one that succeeds rebuilds.
    triedHashes.set(boxRoot, new Map([["src/schemas", "unreadable"]]));
    setSchemaLoadFailures(boxRoot, [{ file: "src/schemas", message: e.message, at: new Date().toISOString() }]);
    console.warn(`Warning: ${e.message}; keeping the box schemas already loaded`);
    return { cardSchemas: [...(boxFileRecords.get(boxRoot)?.values() ?? [])].map((record) => record.card) };
  }

  // Drop this box's prior template registrations up front; the file scan below
  // re-registers whatever still exists. Doing it here (not after the scan) means
  // a removed last schema / deleted dir also drops the box's templates, not just
  // its card types.
  unregisterBoxTemplates(boxRoot);

  triedHashes.set(boxRoot, new Map([...sources].map(([file, { hash }]) => [file, hash])));
  if (sources.size === 0) return noBoxSchemas();

  // A box's schemas dir sits inside the package root, whose own package.json is
  // already "type": "module" and whose own node_modules/beebox (installed
  // like any other dependency) serves `beebox/cards` and
  // `beebox/schema` via native resolution — no resolve hook, and no bare
  // `zod`/`yaml` (only the beebox specifiers resolve).
  const records = boxFileRecords.get(boxRoot) ?? new Map<string, SchemaFileRecord>();
  const seen = new Set<string>();
  const loadedCard: CardSchema[] = [];
  const failures: SchemaLoadFailure[] = [];

  for (const [file, read] of sources) {
    seen.add(read.filePath);
    const card = await loadOneSchemaFile({ read, file, boxRoot, records, failures });
    if (card) loadedCard.push(card);
  }

  // Files that vanished since the last rebuild drop their type (and bookkeeping).
  for (const key of records.keys()) {
    if (!seen.has(key)) records.delete(key);
  }
  boxFileRecords.set(boxRoot, records);
  setSchemaLoadFailures(boxRoot, failures);

  return { cardSchemas: loadedCard };
}

interface LoadOneOptions {
  read: SchemaSource;
  file: string;
  boxRoot: string;
  records: Map<string, SchemaFileRecord>;
  /** Failures for this rebuild accumulate here (see `schema-load-status.ts`). */
  failures: SchemaLoadFailure[];
}

/**
 * Load (or reuse) a single box schema file, maintaining its `SchemaFileRecord`.
 * Returns the CardSchema to include, or undefined to contribute nothing. Any
 * per-file failure (unreadable, throwing import, or no valid default export)
 * falls back to the file's last-good card when one exists — keep-last-good — so
 * an incomplete save never regresses a working type to "unknown". Every
 * failure is also pushed onto `failures` so it surfaces in `bbx status` /
 * `/healthz`, not just a `console.warn`.
 */
async function loadOneSchemaFile({ read, file, boxRoot, records, failures }: LoadOneOptions): Promise<CardSchema | undefined> {
  const { filePath, hash } = read;
  const prior = records.get(filePath);

  if (read.source === undefined) {
    failures.push({ file, message: `failed to read: ${read.error}`, at: new Date().toISOString() });
    if (prior) return reuse(prior, boxRoot);
    console.warn(`Warning: failed to read box schema ${file}: ${read.error}`);
    return undefined;
  }
  if (prior && prior.hash === hash) return reuse(prior, boxRoot);

  try {
    // Cache-bust by content hash: Node permanently caches `import()` by URL, so
    // an edited file needs a fresh URL to be re-read. Identical content yields
    // the same hash → same URL → the existing module is reused (no leak).
    const mod = await import(pathToFileURL(filePath).href + `?v=${hash}`);
    const def: unknown = mod.default;
    if (!isCardSchema(def)) {
      const message = "does not export a default cardSchema()";
      failures.push({ file, message, at: new Date().toISOString() });
      console.warn(`Warning: ${file} does not export a default cardSchema(), skipping`);
      return prior ? reuse(prior, boxRoot) : undefined;
    }
    const rawTemplate: unknown = mod.template;
    const template = isTemplateDefinition(rawTemplate) ? rawTemplate : undefined;
    if (template) registerBoxTemplate(template, boxRoot);
    records.set(filePath, { hash, card: def, template });
    return def;
  } catch (err) {
    const message = errorMessage(err);
    failures.push({ file, message, at: new Date().toISOString() });
    console.warn(`Warning: failed to load box schema ${file}: ${message}`);
    // Keep `prior` (its old hash) so a later fixed save is detected and retried.
    return prior ? reuse(prior, boxRoot) : undefined;
  }
}

/** Re-include a file's last-good load, re-registering its template for this box. */
function reuse(record: SchemaFileRecord, boxRoot: string): CardSchema {
  if (record.template) registerBoxTemplate(record.template, boxRoot);
  return record.card;
}

function isCardSchema(def: unknown): def is CardSchema {
  return isRecord(def) && typeof def["type"] === "string" && "frontmatterSchema" in def;
}

/** Structural guard for a box schema module's optional `template` export. */
function isTemplateDefinition(value: unknown): value is TemplateDefinition {
  return (
    isRecord(value)
    && typeof value["name"] === "string"
    && typeof value["generate"] === "function"
    && "argsSchema" in value
  );
}

/**
 * Get the list of known card types (built-in frontmatter schemas).
 */
export function getCardTypes(): string[] {
  return cardSchemas.list.map(s => s.type);
}

/**
 * Get the card types that belong in content search indexes — every type
 * whose schema doesn't set `searchable: false`. Includes box-local schemas
 * when a boxRoot is given (they default to searchable).
 */
export async function getSearchableTypes(boxRoot?: string): Promise<string[]> {
  const boxCardSchemas = boxRoot ? (await loadBoxSchemas(boxRoot)).cardSchemas : [];
  const allCardSchemas = [...cardSchemas.list, ...boxCardSchemas];
  return allCardSchemas.filter(s => s.searchable).map(s => s.type);
}

/**
 * Build a Map<type, CardSchema> for the markdown-frontmatter loader path.
 *
 * When boxRoot is given, box-local frontmatter schemas (from
 * src/schemas/*.ts) are merged in on top of the built-in ones, so box
 * card types parse and validate as first-class. A box schema whose type
 * collides with a built-in wins (last write) — boxes can override.
 */
export async function createCardSchemaMap(boxRoot?: string): Promise<Map<string, CardSchema>> {
  const map = new Map<string, CardSchema>();
  for (const schema of cardSchemas.list) {
    map.set(schema.type, schema);
  }
  if (boxRoot) {
    const { cardSchemas: boxCardSchemas } = await loadBoxSchemas(boxRoot);
    for (const schema of boxCardSchemas) {
      map.set(schema.type, schema);
    }
  }
  return map;
}
