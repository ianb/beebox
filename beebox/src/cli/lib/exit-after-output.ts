/**
 * Exit once what the command printed has left the process.
 *
 * `process.exit` drops output a pipe has not yet taken: a long
 * `bbx source changes | jq` was cut in the middle of a line. A write
 * callback on an empty write answers at once and `drain` fires only after a
 * refused write, so this polls each stream's own count of unwritten bytes.
 */

import { errnoCode } from "../../shared/error-guards.js";

const pending = (stream: NodeJS.WriteStream): boolean => stream.writableLength > 0 && !stream.destroyed;

/** Both streams are checked in one test: a timer may write to one while the other empties. */
async function drained(): Promise<void> {
  while (pending(process.stdout) || pending(process.stderr)) await new Promise((resolve) => setTimeout(resolve, 5));
}

/**
 * Call before the command prints. The reader of a pipe may leave early
 * (`| head -1`): there is then nobody to write to, and the command still
 * finishes its work and keeps its exit code.
 */
export function tolerateClosedOutput(): void {
  process.stdout.on("error", (e: Error) => {
    if (errnoCode(e) !== "EPIPE") throw e;
  });
}

/** Exit with `code`, or with `process.exitCode` when none is given. */
export async function exitAfterOutput(code?: number): Promise<never> {
  await drained();
  if (code === undefined) process.exit();
  process.exit(code);
}
