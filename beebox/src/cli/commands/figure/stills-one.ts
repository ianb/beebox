/**
 * The child half of `bbx figure stills`: import a compiled figure entry and
 * either list the stills it declares or build them with canvas-loop's
 * `buildStills` into the job's staging directory. Prints one JSON result
 * line. Runs in its own process under the parent's guard (guarded-child.ts),
 * since a still's `draw` is authored code.
 *
 * Plan: plan:canvas-loop-tiles, Track 3.
 */
import { promises as fs } from "node:fs";
import { pathToFileURL } from "node:url";
import { buildStills, toTeaModule, type StillManifest } from "@ianbicking/canvas-loop/headless";
import { errorMessage } from "../../../shared/error-guards.js";
import { isRecord } from "../../../shared/is-record.js";
import { JOB_TOKEN_ENV } from "./guarded-child.js";

/** What the parent asks: list the declared stills, or build them into `dir`. */
export interface StillsJob {
  compiled: string;
  /** The staging directory to build into; absent: only list. */
  dir?: string;
  token: string;
}

/** The child's result line. */
export interface StillsChildResult {
  declared?: string[];
  lines?: string[];
  manifest?: StillManifest;
  errors: string[];
  peakBytes?: number;
}

/** The refusal for a call that did not come from `figure stills`. */
export const STILLS_INTERNAL_REFUSAL = "`stills-one` is internal: run `bbx figure stills <card>`";

function isJob(value: unknown): value is StillsJob {
  return isRecord(value) && typeof value["compiled"] === "string" && typeof value["token"] === "string" && (value["dir"] === undefined || typeof value["dir"] === "string");
}

const peakBytes = (): number => process.resourceUsage().maxRSS * 1024;

async function run(job: StillsJob): Promise<StillsChildResult> {
  let imported: unknown;
  try {
    imported = await import(pathToFileURL(job.compiled).href);
  } catch (error) {
    return { errors: [`loading the entry failed: ${errorMessage(error)}`] };
  }
  if (!isRecord(imported)) return { errors: ["the entry has no exports"] };
  const module = toTeaModule(imported);
  const declared = Object.keys(module.stills ?? {});
  if (job.dir === undefined || declared.length === 0) return { declared, errors: [] };
  const lines: string[] = [];
  const manifest = await buildStills({ module, dir: job.dir, progress: (line) => lines.push(line) });
  return { declared, lines, manifest, errors: [] };
}

/** Run the job in `jobFile`; prints a `StillsChildResult` as the last stdout line. */
export async function runStillsOne(jobFile: string): Promise<void> {
  const parsed: unknown = JSON.parse(await fs.readFile(jobFile, "utf8"));
  // Handshake variable set only by the parent for its own child; not configuration, so it bypasses lib/env.ts.
  const token = process.env[JOB_TOKEN_ENV];
  let result: StillsChildResult;
  if (!isJob(parsed)) result = { errors: ["figure stills-one: malformed job file"] };
  else if (token === undefined || token === "" || parsed.token !== token) result = { errors: [STILLS_INTERNAL_REFUSAL] };
  else {
    try {
      result = await run(parsed);
    } catch (error) {
      result = { errors: [errorMessage(error)] };
    }
  }
  process.stdout.write(`${JSON.stringify({ ...result, peakBytes: peakBytes() })}\n`);
}
