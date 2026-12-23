/** Box-agent inspection and resolution of parked template updates. */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { ScheduledScriptSchema } from "../schemas/scheduled-script/schema.js";
import { parseCard } from "./template-merge.js";
import {
  parkedUpdatePath, readVersions, writeVersions, removeParkedMirror,
  stripBoxOwnedFields, TEMPLATE_UPDATES_DIR,
} from "./install-template-file.js";
import { sha256Hex } from "../lib/content-hash.js";

class InvalidTemplatePathError extends Error {
  constructor() {
    super("Expected a box-relative template path");
    this.name = "InvalidTemplatePathError";
  }
}

class ParkedTemplateChangedError extends Error {
  constructor() {
    super("Parked template changed since it was written; run the installer again before resolving");
    this.name = "ParkedTemplateChangedError";
  }
}

function validateTemplatePath(relPath: string): void {
  if (
    !relPath || relPath === "." || path.isAbsolute(relPath) || relPath.includes("\\")
    || relPath.split("/").includes("..") || path.posix.normalize(relPath) !== relPath
    || relPath.startsWith(`${TEMPLATE_UPDATES_DIR}/`)
  ) {
    throw new InvalidTemplatePathError();
  }
}

function ownedFieldsForPath(relPath: string): readonly string[] {
  return relPath.endsWith(".scheduled-script.card")
    ? (ScheduledScriptSchema.templateMerge?.boxOwnedFields ?? [])
    : [];
}

/** The on-disk file and parked copy for `relPath`. */
function templatePaths(boxRoot: string, relPath: string): { local: string; parked: string } {
  return { local: path.join(boxRoot, relPath), parked: path.join(boxRoot, parkedUpdatePath(relPath)) };
}

export async function readTemplateUpdate(boxRoot: string, relPath: string): Promise<{ local: string; parked: string; stock: string | null; stockHash: string | null }> {
  validateTemplatePath(relPath);
  const paths = templatePaths(boxRoot, relPath);
  const [local, parked, versions] = await Promise.all([
    fs.readFile(paths.local, "utf-8"),
    fs.readFile(paths.parked, "utf-8"),
    readVersions(boxRoot),
  ]);
  return { local, parked, stock: versions[relPath]?.stock ?? null, stockHash: versions[relPath]?.sha256 ?? null };
}

/** Record an agent's completed resolution of the currently parked version. */
export async function resolveTemplateUpdate({ boxRoot, relPath, accept }: { boxRoot: string; relPath: string; accept: boolean }): Promise<void> {
  validateTemplatePath(relPath);
  const { local, parked } = templatePaths(boxRoot, relPath);
  const upstream = await fs.readFile(parked, "utf-8");
  if (relPath.endsWith(".card")) parseCard(upstream);
  await fs.access(local);
  const versions = await readVersions(boxRoot);
  const fields = ownedFieldsForPath(relPath);
  const parkedHash = sha256Hex(stripBoxOwnedFields(upstream, fields));
  const pending = versions[relPath]?.pending;
  if (pending !== undefined && pending !== parkedHash) throw new ParkedTemplateChangedError();
  const hash = pending ?? parkedHash;
  if (accept) await fs.writeFile(local, upstream);
  versions[relPath] = { sha256: hash, "installed-at": new Date().toISOString(), stock: upstream };
  await writeVersions(boxRoot, versions);
  await removeParkedMirror(boxRoot, relPath);
}
