/**
 * `.beebox/view-tricks.jsonl`: one line for each trick a view's button asked
 * for. Gitignored, like the notification log, so a press leaves nothing to
 * commit. A line records a request; it does not prove that a person pressed.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../../shared/error-guards.js";

const LOG = ".beebox/view-tricks.jsonl";
const OLDER_LOG = ".beebox/view-tricks.1.jsonl";
const ROTATE_BYTES = 1024 * 1024;
const MAX_INPUT_CHARS = 1000;

interface ViewTrickLine {
  at: string;
  caller: string;
  trick: string;
  view: string;
  card: string;
  input: string;
  result: "answered" | "refused" | "broken";
  /** Joins a broken run to the server log. */
  reference: string;
}

export async function logViewTrick(boxRoot: string, line: ViewTrickLine): Promise<void> {
  const file = path.join(boxRoot, LOG);
  try {
    if ((await fs.stat(file)).size > ROTATE_BYTES) await fs.rename(file, path.join(boxRoot, OLDER_LOG));
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, `${JSON.stringify({ ...line, input: line.input.slice(0, MAX_INPUT_CHARS) })}\n`);
}
