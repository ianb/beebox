/** The box boundary for Codex threads: which working directories belong to a box. */

import * as fs from "node:fs";
import { errnoCode } from "../../../../shared/error-guards.js";
import { isWithin } from "../../../../lib/box-containment.js";

class CodexSessionOutsideBoxError extends Error {
  constructor() {
    super("Codex session belongs to a working directory outside this box");
    this.name = "CodexSessionOutsideBoxError";
  }
}

/**
 * The thread's working directory no longer exists, so nothing shows the thread
 * belongs to this box. A store read answers "absent" for it.
 */
export class CodexSessionCwdMissingError extends Error {
  constructor(cause: unknown) {
    super("Codex session's working directory no longer exists", { cause });
    this.name = "CodexSessionCwdMissingError";
  }
}

function realThreadCwd(threadCwd: string): string {
  try {
    return fs.realpathSync(threadCwd);
  } catch (e) {
    if (errnoCode(e) === "ENOENT") throw new CodexSessionCwdMissingError(e);
    throw e;
  }
}

/** `thread/read` accepts any known ID, so enforce the box boundary ourselves. */
export function assertCodexThreadCwd(boxRoot: string, threadCwd: string): void {
  const realBoxRoot = fs.realpathSync(boxRoot);
  if (isWithin(realBoxRoot, realThreadCwd(threadCwd))) return;
  throw new CodexSessionOutsideBoxError();
}
