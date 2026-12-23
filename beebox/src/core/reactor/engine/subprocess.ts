/**
 * Subprocess wrappers for `bbx engine wakeup` (sync) and `bbx engine finalize`.
 *
 * These spawn the `bbx` CLI as a child process so the reactor can
 * delegate sync and finalize to the same code paths used by manual
 * CLI invocations. They stream stdout/stderr to the reactor's log
 * callback for visibility.
 */

import { buildToolingScriptEnv } from "../../script-env/core.js";
import { runCollectedChild } from "../../../lib/run-child.js";
import { errorMessage } from "../../../shared/error-guards.js";

/**
 * Run `bbx <command>` as a subprocess, streaming output to `onLog`. Returns
 * whether it exited 0; a failure-to-spawn is logged as `<label> error: …` and
 * reported as `false` (the reactor treats both the same — the step didn't
 * succeed).
 */
async function runBbxSubcommand(
  boxRoot: string,
  { argv, label, onLog }: { argv: readonly string[]; label: string; onLog: ((text: string) => void) | undefined }
): Promise<boolean> {
  // Tooling profile: this child IS `bbx engine wakeup`/`bbx engine finalize` — it runs the
  // connectors, so it needs the connector credentials an agent must not see.
  const env = await buildToolingScriptEnv(boxRoot);
  try {
    const { code } = await runCollectedChild({
      command: "bbx",
      args: [...argv],
      cwd: boxRoot,
      env,
      ...(onLog !== undefined ? { onChunk: onLog } : {}),
    });
    return code === 0;
  } catch (err) {
    onLog?.(`${label} error: ${errorMessage(err)}\n`);
    return false;
  }
}

/**
 * Run `bbx wakeup` as a subprocess to sync external sources.
 */
export async function runSync(boxRoot: string, onLog?: (text: string) => void): Promise<boolean> {
  return runBbxSubcommand(boxRoot, { argv: ["engine", "wakeup"], label: "Sync", onLog });
}

/**
 * Run `bbx engine finalize` as a subprocess to flush outbound cards.
 */
export async function runFinalize(boxRoot: string, onLog?: (text: string) => void): Promise<boolean> {
  return runBbxSubcommand(boxRoot, { argv: ["engine", "finalize"], label: "Finalize", onLog });
}
