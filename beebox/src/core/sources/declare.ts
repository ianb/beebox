/**
 * Reading a source's declaration: its card, by name. See
 * plan:web-data-sources (Track B).
 */

import { cardFields, loadCardFile } from "../card-io.js";
import { errnoCode } from "../../shared/error-guards.js";
import { createCardSchemaMap } from "../../schemas.js";
import { SourceSchema, type SourceFields, type SourceStatus } from "../../schemas/source/schema.js";
import { parseDuration } from "../../scheduled-script-duration.js";
import { sourcePaths, type SourcePaths } from "./paths.js";
import { DEFAULT_LOG_RETENTION, type Retention } from "./store/history.js";

export class SourceNotFoundError extends Error {
  constructor(name: string, cardRel: string) {
    super(`no source named "${name}" (${cardRel} does not exist); bbx source list shows the sources`);
    this.name = "SourceNotFoundError";
  }
}

export interface DeclaredSource {
  name: string;
  paths: SourcePaths;
  fields: SourceFields;
  status: SourceStatus;
  retention: Retention;
}

function retentionOf(fields: SourceFields): Retention {
  const { records, changes, runs } = fields.retention;
  return {
    records: records === "all" ? "all" : { ...(records.age === undefined ? {} : { ageMs: parseDuration(records.age) }), ...(records.count === undefined ? {} : { count: records.count }) },
    changes: changes === undefined ? DEFAULT_LOG_RETENTION.changes : parseDuration(changes),
    runs: runs === undefined ? DEFAULT_LOG_RETENTION.runs : parseDuration(runs),
  };
}

export async function loadSource(boxRoot: string, name: string): Promise<DeclaredSource> {
  const paths = sourcePaths(boxRoot, name);
  const cardSchemas = await createCardSchemaMap(boxRoot);
  try {
    const card = await loadCardFile(paths.card, { cardSchemas });
    const fields = cardFields(card, SourceSchema);
    return { name, paths, fields, status: fields.operating ?? "active", retention: retentionOf(fields) };
  } catch (e) {
    if (errnoCode(e) === "ENOENT") throw new SourceNotFoundError(name, paths.cardRel);
    throw e;
  }
}
