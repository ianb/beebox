/**
 * Record schemas: the named JSON Schema a source's record data must match.
 * A name is a built-in below or a box file
 * `_config/sources/schemas/<name>.schema.json`. Views select sources by
 * schema name. See plan:web-data-sources (Ontology, "Schema").
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { errnoCode, errorMessage } from "../../shared/error-guards.js";
import { isRecord } from "../../shared/is-record.js";
import { SOURCES_DIR } from "./paths.js";

/** One item of an RSS or Atom feed. */
const FEED_ITEM = {
  type: "object",
  required: ["title"],
  properties: {
    title: { type: "string" },
    link: { type: "string" },
    published: { type: "string" },
    summary: { type: "string" },
    enclosure: { type: "string" },
  },
  additionalProperties: false,
} as const;

const BUILTIN_RECORD_SCHEMAS: Record<string, unknown> = { "feed-item": FEED_ITEM };

export class RecordSchemaError extends Error {
  constructor(name: string, detail: string) {
    super(`record schema "${name}": ${detail}`);
    this.name = "RecordSchemaError";
  }
}

export interface RecordSchema {
  name: string;
  /** Changes when the schema's content does. */
  hash: string;
  /** Validation messages for one record's data; empty when valid. */
  validate: (data: unknown) => string[];
}

export function boxRecordSchemaPath(name: string): string {
  return `${SOURCES_DIR}/schemas/${name}.schema.json`;
}

async function readSchemaJson(boxRoot: string, name: string): Promise<unknown> {
  const rel = boxRecordSchemaPath(name);
  let text: string;
  try {
    text = await fs.readFile(path.join(boxRoot, rel), "utf8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
    if (name in BUILTIN_RECORD_SCHEMAS) return BUILTIN_RECORD_SCHEMAS[name];
    throw new RecordSchemaError(name, `not a built-in (${Object.keys(BUILTIN_RECORD_SCHEMAS).join(", ")}) and ${rel} does not exist`);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new RecordSchemaError(name, `${rel} is not JSON: ${errorMessage(e)}`);
  }
}

/** Load a record schema by name. A box file wins over a built-in of the same name. */
export async function loadRecordSchema(boxRoot: string, name: string): Promise<RecordSchema> {
  const json = await readSchemaJson(boxRoot, name);
  if (!isRecord(json)) throw new RecordSchemaError(name, "must be a JSON object describing one record");
  let schema: z.ZodType;
  try {
    schema = z.fromJSONSchema(json);
  } catch (e) {
    throw new RecordSchemaError(name, `could not be read as JSON Schema: ${errorMessage(e)}`);
  }
  const validate = (data: unknown): string[] => {
    const parsed = schema.safeParse(data);
    if (parsed.success) return [];
    return parsed.error.issues.map((issue) => `${issue.path.length === 0 ? "(record)" : issue.path.join(".")}: ${issue.message}`);
  };
  return { name, hash: createHash("sha256").update(JSON.stringify(json)).digest("hex").slice(0, 16), validate };
}
