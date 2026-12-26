/** Runs a `background` case through the real procedure engine or reactor, on the box's pinned model. */

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startProcedure } from "../../../../core/procedure/engine/core.js";
import { runReactor } from "../../../../core/reactor/engine/core.js";
import { BOX_DIRS } from "../../../../lib/paths/core.js";
import type { SentTurn } from "../chat-job.js";

class ProcedureBrokeOffError extends Error {
  readonly procedure: string;
  constructor(procedure: string, detail: string) {
    super(`the procedure ${procedure} broke off: ${detail}`);
    this.name = "ProcedureBrokeOffError";
    this.procedure = procedure;
  }
}

/** A tier named in a step beats the box's pin, so the bench's copy names none and every step runs on the arm. */
export async function dropNamedTiers(boxRoot: string, procedure: string): Promise<void> {
  const file = join(boxRoot, BOX_DIRS.procedures, `${procedure}.procedure.card`);
  await writeFile(file, (await readFile(file, "utf8")).replaceAll(/^ +model: \w+\n/gm, ""));
}

/**
 * A step that failed its own validation is a result, and the checks judge it; a
 * procedure that never reached validation is a broken run. The engine's output
 * is kept in `logFile` for a person to read.
 */
export async function runBackgroundJob(boxRoot: string, { procedure, logFile }: { procedure: string | null; logFile: string }): Promise<SentTurn[]> {
  let output = "";
  const write = (text: string): void => { output += text; };
  const sentAt = Date.now();
  try {
    if (procedure === null) await runReactor({ boxRoot, maxCycles: 1, onLog: write });
    else {
      const result = await startProcedure({ ctx: { boxRoot, write, writeLine: (text) => { write(`${text}\n`); } }, procedureNameOrPath: procedure });
      if (!result.ok && !output.includes("  Validating...")) throw new ProcedureBrokeOffError(procedure, result.error.message);
    }
    return [{ message: "", sentAt, settledMs: Date.now() - sentAt, events: [] }];
  } finally {
    await writeFile(logFile, output);
  }
}
