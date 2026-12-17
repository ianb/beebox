/**
 * What source reviews decided, `.beebox/reviewed-sources.json` (gitignored
 * `.beebox/` state). `listed` is what the last `check` handed the agent;
 * `reviewed` is the last outcome for each source and reason. A lost file only means a source
 * is reviewed again early.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { errnoCode } from "../../../shared/error-guards.js";
import { OUTCOMES, REASONS } from "../select.js";

const LATCH_PATH = ".beebox/reviewed-sources.json";

const LatchSchema = z.object({
  reviewed: z.record(z.string(), z.partialRecord(z.enum(REASONS), z.object({ at: z.string(), outcome: z.enum(OUTCOMES), why: z.string() }))),
  listed: z.object({ at: z.string(), sources: z.record(z.string(), z.array(z.enum(REASONS))) }).nullable(),
});
export type SourceReviewLatch = z.infer<typeof LatchSchema>;

export async function loadSourceReviewLatch(boxRoot: string): Promise<SourceReviewLatch> {
  try {
    return LatchSchema.parse(JSON.parse(await fs.readFile(path.join(boxRoot, LATCH_PATH), "utf8")));
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") console.warn("Could not read the source review record, treating it as empty:", e);
    return { reviewed: {}, listed: null };
  }
}

export async function saveSourceReviewLatch(boxRoot: string, latch: SourceReviewLatch): Promise<void> {
  const file = path.join(boxRoot, LATCH_PATH);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(latch, null, 2)}\n`);
}
