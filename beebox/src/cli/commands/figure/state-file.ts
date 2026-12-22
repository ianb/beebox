/** Read the figure state `bbx figure run --at` renders (`shared/figure-point.ts`). */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { figureStateFileSchema, type FigureStateFile } from "../../../shared/figure-point.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { FigureRunError } from "./run.js";
import { POINT_LABEL } from "./run-record.js";

/** Replay time allowed per tick, over the plain default: about 2 ms a tick was measured for a heavy example. */
const MS_PER_TICK = 10;
const LONGEST_MS = 600_000;

export function replayTimeout(state: FigureStateFile | undefined, plain: number): number {
  return state === undefined ? plain : Math.min(LONGEST_MS, Math.max(plain, state.recording.at * MS_PER_TICK));
}

export async function readFigureState(boxRoot: string, file: string): Promise<FigureStateFile> {
  // A path the caller typed, not a card ref: the caller can read the file anyway, so a lexical check is enough.
  const abs = path.resolve(boxRoot, file.replace(/^\/+(?=_tmp\/)/u, ""));
  const rel = path.relative(boxRoot, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new FigureRunError({ detail: `--at ${file}: not inside this box` });
  let text: string;
  try {
    text = await fs.readFile(abs, "utf8");
  } catch (error) {
    throw new FigureRunError({ detail: `--at ${file}: ${errnoCode(error) === "ENOENT" ? "no such file" : errorMessage(error)}. A figure's state is kept for a week. If the message came just now, the page may still be saving it: try once more; after that, it could not be saved. The message's state attribute still says the tick, params and seed` });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new FigureRunError({ detail: `--at ${file}: not JSON (${errorMessage(error)})` });
  }
  const parsed = figureStateFileSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const problem = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  throw new FigureRunError({ detail: `--at ${file}: not a saved figure state (${problem})` });
}

/** What the reader of the image must know that it does not show. */
export function stateNotes(state: FigureStateFile): string[] {
  return [
    `the ring marks the selected point, ${String(state.point.x)},${String(state.point.y)}; the figure's code as it is now drew this`,
    ...(state.recording.exact ? [] : ["this may be one tick later than what was on screen"]),
  ];
}

/** A `--at` run's result: a figure can take snapshots of its own on the way, so list only the one this run was for. */
export function pointResult<R extends { ok: boolean; notes?: string[]; snapshots?: { labels: string[] }[] }>(result: R, state: FigureStateFile): R {
  const snapshots = result.snapshots?.filter((s) => s.labels.includes(POINT_LABEL)).slice(-1);
  return { ...result, ...(snapshots === undefined ? {} : { snapshots }), notes: [...(result.notes ?? []), ...(result.ok ? stateNotes(state) : [])] };
}
