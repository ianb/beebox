// What `cli run` prints after a run, and its exit code. Warnings are advisory:
// each is printed, and a closing line after the transcript path counts them,
// but they leave the exit code at 0. A failed run or a sketch's
// `console.error` (an error line) exits 1.
import type { RunResult } from "../recorder/frame-recorder.js";

/** Where the report goes: `out` for the transcript path, `err` for problems and the closing count. */
export interface ReportSink {
  out: (line: string) => void;
  err: (line: string) => void;
}

/** Print `result`; the exit code it calls for. */
export function reportRun(result: RunResult, sink: ReportSink): 0 | 1 {
  for (const error of result.errors) sink.err(error);
  for (const line of result.errorLines) sink.err(`error: ${line}`);
  for (const line of result.warnLines) sink.err(`warning: ${line}`);
  sink.out(`${result.transcriptPath} — ${result.framesRun} frames`);
  const n = result.warnLines.length;
  if (n > 0) sink.err(`${n} ${n === 1 ? "warning" : "warnings"} (advisory; frames and transcript are written)`);
  for (const line of result.warnSummary) sink.err(`  ${line}`);
  return result.errors.length > 0 || result.errorLines.length > 0 ? 1 : 0;
}
