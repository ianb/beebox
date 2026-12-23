import { readFileSync } from "node:fs";

/** Read and parse a JSON file a walk wrote. Callers state the shape they expect. */
export function readJson<T>(path: string): T {
  // eslint-disable-next-line no-restricted-syntax -- parse boundary: JSON.parse returns `any`, and this is the one place a walk's files become typed.
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

/** Parse one line of a JSONL file. */
export function parseJsonLine<T>(line: string): T {
  // eslint-disable-next-line no-restricted-syntax -- parse boundary: JSON.parse returns `any`.
  return JSON.parse(line) as T;
}
