/**
 * `run.json`: what a finished `bbx figure run` captured, written beside its
 * transcript so `bbx figure diff` can match two runs by their snapshot
 * labels without reading file names or the transcript
 * (plan:figure-run-compare, Phase 2).
 *
 * The field names are format 1's, from before dapple's words changed to
 * ticks: `frame` holds a capture's tick (an input position for a figure with
 * no time) and `framesRun` the ticks or inputs run. They stay, so `bbx figure
 * diff` compares a run made before the change with one made after it.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { isRecord } from "../../../shared/is-record.js";

export const RUN_RECORD = "run.json";

/** One captured image: its tick (`frame`), the snapshot labels taken there, and its file in the run's folder. */
export interface RunCapture {
  readonly frame: number;
  readonly labels: readonly string[];
  readonly file: string;
  /** The last image, captured because no snapshot ran: never matched by label. */
  readonly fallback: boolean;
}

export interface RunRecord {
  readonly format: 1;
  /** The figure's entry, box-relative. */
  readonly entry: string;
  /** Ticks run, or inputs run for a figure with no time. */
  readonly framesRun: number;
  /** No error: the run reached its end. */
  readonly ok: boolean;
  readonly captures: readonly RunCapture[];
}

export async function writeRunRecord(outDir: string, record: RunRecord): Promise<void> {
  await fs.writeFile(path.join(outDir, RUN_RECORD), `${JSON.stringify(record, null, 2)}\n`);
}

const isCapture = (v: unknown): v is RunCapture =>
  isRecord(v) && typeof v["frame"] === "number" && Array.isArray(v["labels"]) && v["labels"].every((l) => typeof l === "string") && typeof v["file"] === "string" && path.basename(v["file"]) === v["file"] && typeof v["fallback"] === "boolean";

/** The record in `dir`, or why it cannot be read (a folder from before run.json, or not a run's output). */
export async function readRunRecord(dir: string): Promise<RunRecord | { problem: string }> {
  let text: string;
  try {
    text = await fs.readFile(path.join(dir, RUN_RECORD), "utf8");
  } catch (error) {
    if (errnoCode(error) !== "ENOENT") throw error;
    return { problem: `no ${RUN_RECORD}: not the output of a finished bbx figure run (or one from before ${RUN_RECORD}); run it again with --out` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { problem: `${RUN_RECORD} is not JSON: ${errorMessage(error)}` };
  }
  if (!isRecord(raw) || raw["format"] !== 1 || typeof raw["entry"] !== "string" || typeof raw["framesRun"] !== "number" || typeof raw["ok"] !== "boolean" || !Array.isArray(raw["captures"]) || !raw["captures"].every(isCapture)) {
    return { problem: `${RUN_RECORD} is not a run record (format 1)` };
  }
  return { format: 1, entry: raw["entry"], framesRun: raw["framesRun"], ok: raw["ok"], captures: raw["captures"] };
}

/** The label of the image a `--at` run makes. */
export const POINT_LABEL = "point";
