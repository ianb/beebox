// What `cli run` prints after a run, and its exit code. Warnings are advisory:
// each is printed, and a closing line after the transcript path counts them,
// but they leave the exit code at 0. A failed run or a figure's
// `console.error` (an error line) exits 1.
import { dirname, join, relative } from "node:path";
import { invocation } from "../help.js";
import type { RunResult } from "../recorder/tick-recorder.js";

/** Where the report goes: `out` for the transcript path, `err` for problems and the closing count. */
export interface ReportSink {
  out: (line: string) => void;
  err: (line: string) => void;
}

function sheetCommand(dir: string): string {
  const path = relative(process.cwd(), dir) || ".";
  const arg = path.startsWith("-") ? "./" + path : path;
  const quoted = /^[a-zA-Z0-9_./-]+$/u.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`;
  return `${invocation} sheet ${quoted}`;
}

/** Print `result`; the exit code it calls for. */
export function reportRun(result: RunResult, sink: ReportSink): 0 | 1 {
  for (const error of result.errors) sink.err(error);
  for (const line of result.errorLines) sink.err(`error: ${line}`);
  for (const line of result.warnLines) sink.err(`warning: ${line}`);
  sink.out(`${result.transcriptPath} — ${result.inputsRun === undefined ? result.ticksRun + " ticks" : result.inputsRun + " inputs"}`);
  const n = result.warnLines.length;
  if (n > 0) sink.err(`${n} ${n === 1 ? "warning" : "warnings"} (advisory, see USING.md#run-warnings)`);
  for (const line of result.warnSummary) sink.err(`  ${line}`);
  const files = result.imageFiles;
  if (files.length > 0) {
    const dir = dirname(result.transcriptPath);
    const path = (file: string) => relative(process.cwd(), join(dir, file));
    const names = files.length <= 12 ? files.map(path) : [...files.slice(0, 4).map(path), "…", ...files.slice(-4).map(path)];
    sink.out(`${files.length} image${files.length === 1 ? "" : "s"}: ${names.join(" ")}`);
    if (result.imageCount > 2) sink.out(`View snapshots together: ${sheetCommand(dir)}`);
  }
  return result.errors.length > 0 || result.errorLines.length > 0 ? 1 : 0;
}
