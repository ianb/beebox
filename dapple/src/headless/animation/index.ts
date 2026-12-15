import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CliError } from "../errors.js";

export interface Observation {
  history?: string;
  position: number;
  through: number;
  file: string;
  labels: string[];
}

export interface CaptureIndex {
  kind: "timed" | "untimed";
  positions: number;
  tickRate?: number;
  complete: boolean;
  captures: Observation[];
}

/** Older runs have only a transcript. Never interpret a broken index as one. */
export function readIndex(dir: string): CaptureIndex | undefined {
  const file = join(dir, "captures.json");
  if (!existsSync(file)) return undefined;
  const index: (Omit<CaptureIndex, "captures"> & { captures: (Observation | null)[] }) | null = JSON.parse(readFileSync(file, "utf8"));
  const bad = (): never => { throw new CliError({ detail: `invalid capture index in ${file}` }); };
  if (index === null) throw new CliError({ detail: `invalid capture index in ${file}` });
  if (!["timed", "untimed"].includes(index.kind) || typeof index.complete !== "boolean" ||
      !Number.isSafeInteger(index.positions) || index.positions < 0 || !Array.isArray(index.captures) ||
      (index.kind === "timed" && (!Number.isFinite(index.tickRate) || !(Number(index.tickRate) > 0)))) bad();
  let previous = -1;
  for (const c of index.captures) {
    if (c === null) return bad();
    if (typeof c !== "object" || !Number.isSafeInteger(c.position) || c.position <= previous || !Number.isSafeInteger(c.through) ||
        c.through < c.position || c.through >= index.positions || typeof c.file !== "string" ||
        !/^(?:tick|input)-\d+(?:-[a-z0-9-]+)?\.png$/u.test(c.file) ||
        !Array.isArray(c.labels) || !c.labels.every(s => typeof s === "string")) bad();
    previous = c.through;
  }
  return { ...index, captures: index.captures.filter(c => c !== null) };
}
