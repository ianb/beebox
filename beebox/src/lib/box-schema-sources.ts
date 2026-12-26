/**
 * A box's own schema files (`src/schemas/*.ts`) as they are on disk now, with
 * the content hash `src/schemas.ts` loads each under.
 */

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode, errorMessage } from "../shared/error-guards.js";
import { boxCodePaths, getBoxShapeIfPresent } from "./box-shape.js";

/** One schema file as read from disk; `source` is absent when it could not be read. */
export type SchemaSource =
  | { filePath: string; hash: string; source: string }
  | { filePath: string; hash: "unreadable"; source: undefined; error: string };

/** The schemas directory is there but could not be listed, so nothing is known about its files. */
export class SchemasDirUnreadableError extends Error {
  constructor(schemasDir: string, cause: unknown) {
    super(`could not read box schemas dir ${schemasDir}: ${errorMessage(cause)}`, { cause });
    this.name = "SchemasDirUnreadableError";
  }
}

/** Every box-local schema file by name. Empty for no box, no schemas dir, or an empty one. */
export async function readSchemaSources(boxRoot: string): Promise<Map<string, SchemaSource>> {
  const sources = new Map<string, SchemaSource>();
  // A path that isn't a box (no beebox package.json beside `_config/`, no
  // marker) has no box-local schemas; a malformed or pre-v3 shape record or a
  // broken package.json still throws (getBoxShapeIfPresent rethrows them).
  const lookup = await getBoxShapeIfPresent(boxRoot);
  if (!lookup.found) return sources;
  const schemasDir = boxCodePaths(lookup.shape).schemasDir;
  let files: string[];
  try {
    files = await readdir(schemasDir);
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return sources;
    throw new SchemasDirUnreadableError(schemasDir, e);
  }
  for (const file of files.filter((f) => f.endsWith(".ts") && !f.startsWith("."))) {
    const filePath = join(schemasDir, file);
    try {
      const source = await readFile(filePath, "utf8");
      sources.set(file, { filePath, source, hash: createHash("sha256").update(source).digest("hex").slice(0, 16) });
    } catch (err) {
      sources.set(file, { filePath, source: undefined, hash: "unreadable", error: errorMessage(err) });
    }
  }
  return sources;
}
