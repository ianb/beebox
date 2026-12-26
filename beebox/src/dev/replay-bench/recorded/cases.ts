/** Reads the recorded cases the importer wrote. They stay in the private data directory. */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { BenchCase } from "../types.js";
import { caseFileSchema, type CaseFile } from "./case-file.js";
import { recordedChecks } from "./checks.js";

export type RecordedCase = BenchCase & Omit<CaseFile, "expected">;

export async function loadRecordedCases(dir: string): Promise<RecordedCase[]> {
  const names = (await fs.readdir(dir)).filter((name) => name.endsWith(".json")).toSorted();
  return Promise.all(names.map(async (name) => {
    const { expected, ...rest } = caseFileSchema.parse(JSON.parse(await fs.readFile(path.join(dir, name), "utf8")));
    return { ...rest, checks: recordedChecks(expected) };
  }));
}
