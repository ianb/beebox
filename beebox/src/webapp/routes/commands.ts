/**
 * Streaming command execution: run a registered command and emit its output
 * line by line. The HTTP routes that once served it are gone (the commands are
 * on tRPC; the last route here, `POST /api/upload`, had no client and was
 * removed 2026-11-22).
 */

import {
  runCommand,
  type CommandContext,
} from "../../core/command-runner.js";
import { errorMessage } from "../../shared/error-guards.js";

/**
 * Output line for streaming command execution.
 */
export interface OutputLine {
  type: "output" | "result";
  text?: string;
  success?: boolean;
  data?: unknown;
  error?: string;
}

/**
 * Execute a command, emitting OutputLine messages via the callback.
 *
 * Returns the final result. This is the testable core of streaming command
 * execution — the route handler just wires `emit` to SSE format.
 */
export async function executeCommandStreaming(options: {
  command: string;
  args: Record<string, unknown>;
  boxRoot: string;
  emit: (line: OutputLine) => void;
}): Promise<OutputLine> {
  const { command, args, boxRoot, emit } = options;

  const ctx: CommandContext = {
    boxRoot,
    write: (text: string) => emit({ type: "output", text }),
    writeLine: (text: string) => emit({ type: "output", text }),
  };

  try {
    const result = await runCommand({ name: command, args, ctx });
    const resultLine: OutputLine = result.success
      ? { type: "result", success: true, data: result.data }
      : { type: "result", success: false, data: result.data, error: result.error ?? "Unknown error" };
    emit(resultLine);
    return resultLine;
  } catch (error) {
    const errorLine: OutputLine = {
      type: "result",
      success: false,
      error: errorMessage(error),
    };
    emit(errorLine);
    return errorLine;
  }
}
