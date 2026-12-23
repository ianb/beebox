/** Load the ledger's files from `dev/code-ledger/`. */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ZodError } from "zod";
import {
  decisionsSchema,
  factsSchema,
  featuresSchema,
  overlapSchema,
  rowSchema,
  slicesSchema,
  type Decision,
  type Facts,
  type Feature,
  type Overlap,
  type Row,
  type Slices,
} from "./schema.js";

export const repoRoot = resolve(import.meta.dirname, "../../..");
export const dataDir = join(repoRoot, "dev/code-ledger");

function readJson(name: string): unknown {
  return JSON.parse(readFileSync(join(dataDir, name), "utf8"));
}

export function loadSlices(): Slices {
  return slicesSchema.parse(readJson("slices.json"));
}

export function loadFeatures(): Feature[] {
  return featuresSchema.parse(readJson("features.json"));
}

export function loadFacts(): Facts {
  return factsSchema.parse(readJson("facts.json"));
}

export function loadDecisions(): Decision[] {
  return decisionsSchema.parse(readJson("decisions.json"));
}

export function loadOverlaps(): Overlap[] {
  const lines = readFileSync(join(dataDir, "overlaps.jsonl"), "utf8").split("\n");
  return lines.filter((line) => line !== "").map((line) => overlapSchema.parse(JSON.parse(line)));
}

function issuesOf(error: ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`.trim()).join("; ");
}

export function parseRows(params: { text: string; name: string }): { rows: Row[]; problems: string[] } {
  const rows: Row[] = [];
  const problems: string[] = [];
  for (const [index, line] of params.text.split("\n").entries()) {
    if (line.trim() === "") continue;
    const where = `${params.name}:${String(index + 1)}`;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      problems.push(`${where}: not JSON: ${e.message}`);
      continue;
    }
    const parsed = rowSchema.safeParse(value);
    if (parsed.success) rows.push(parsed.data);
    else problems.push(`${where}: ${issuesOf(parsed.error)}`);
  }
  return { rows, problems };
}

export function loadRows(slice: string): { rows: Row[]; problems: string[] } {
  const file = join(dataDir, "slices", `${slice}.jsonl`);
  if (!existsSync(file)) return { rows: [], problems: [`slices/${slice}.jsonl: missing`] };
  return parseRows({ text: readFileSync(file, "utf8"), name: `slices/${slice}.jsonl` });
}
