/**
 * Launching a trick: a box script run as a subprocess via tsx, with the box
 * script environment and the secrets the trick declares. `bbx trick` and the
 * source runner (`commands/source/recipe-launch.ts`) both start tricks here.
 */

import * as path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { buildScriptEnv } from "../../core/script-env/core.js";
import { readTrickSecrets, resolveTrickSecret } from "./trick-secrets.js";

const require = createRequire(import.meta.url);

/** Resolve the tsx CLI binary from bbx's own dependencies. */
function resolveTsx(): string {
  // tsx/cli is the entry point for the tsx binary
  return require.resolve("tsx/cli");
}

/** The trick's process could not be started, so there is no exit status. */
export class TrickStartError extends Error {
  constructor(name: string, cause: Error) {
    super(`Trick "${name}" could not be started: ${cause.message}`, { cause });
    this.name = "TrickStartError";
  }
}

export interface RunTrickOptions {
  boxRoot: string;
  tricksDir: string;
  name: string;
  entryPoint: string;
  args: string[];
  /** Added to the trick's environment after the box script environment. */
  extraEnv?: Record<string, string>;
}

/**
 * Run a trick as a subprocess via tsx. The subprocess cwd is `tricksDir`
 * (`boxRoot/src/tricks`, the box's one root) so relative imports and the
 * trick's own `package.json` resolve correctly.
 * Returns the exit code; throws `TrickStartError` when no process started.
 */
export async function runTrick(opts: RunTrickOptions): Promise<number> {
  const env = await buildScriptEnv(opts.boxRoot, {
    BBX_BOX_ROOT: opts.boxRoot,
    BBX_TRICK_NAME: opts.name,
    ...opts.extraEnv,
  });
  const declarations = await readTrickSecrets(path.dirname(opts.entryPoint));
  for (const declaration of declarations) {
    const resolved = await resolveTrickSecret({ env, declaration });
    if (resolved.suspect) {
      console.warn(`Secret "${declaration.name}" is marked suspect; the trick may receive an authentication failure.`);
    }
    env[declaration.env] = resolved.value;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [resolveTsx(), opts.entryPoint, ...opts.args], {
      cwd: opts.tricksDir,
      env,
      stdio: "inherit",
    });

    child.on("error", (err) => {
      reject(new TrickStartError(opts.name, err));
    });

    child.on("close", (code) => {
      resolve(code ?? 1);
    });
  });
}
