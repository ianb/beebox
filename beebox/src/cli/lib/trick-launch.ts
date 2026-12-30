/**
 * Launching a trick: a box script run as a subprocess via tsx, with the box
 * script environment and the secrets the trick declares. `bbx trick`, the
 * source runner (`commands/source/recipe-launch.ts`) and a view's button
 * (`webapp/routes/view-trick/run.ts`) all start tricks from here.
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
 * What Node is started with to run a trick. The cwd is `tricksDir`
 * (`boxRoot/src/tricks`, the box's one root) so relative imports and the
 * trick's own `package.json` resolve correctly. `secrets` are the values the
 * environment carries, for a caller that shows the output to a person.
 */
export async function prepareTrick(opts: RunTrickOptions): Promise<{ args: string[]; cwd: string; env: NodeJS.ProcessEnv; secrets: string[] }> {
  const env = await buildScriptEnv(opts.boxRoot, {
    BBX_BOX_ROOT: opts.boxRoot,
    BBX_TRICK_NAME: opts.name,
    ...opts.extraEnv,
  });
  const secrets = [env.BBX_AGENT_TOKEN ?? ""];
  const declarations = await readTrickSecrets(path.dirname(opts.entryPoint));
  for (const declaration of declarations) {
    const resolved = await resolveTrickSecret({ env, declaration });
    if (resolved.suspect) {
      console.warn(`Secret "${declaration.name}" is marked suspect; the trick may receive an authentication failure.`);
    }
    env[declaration.env] = resolved.value;
    secrets.push(resolved.value);
  }
  return { args: [resolveTsx(), opts.entryPoint, ...opts.args], cwd: opts.tricksDir, env, secrets: secrets.filter((value) => value !== "") };
}

/** Run a trick on this terminal. Returns the exit code; throws `TrickStartError` when no process started. */
export async function runTrick(opts: RunTrickOptions): Promise<number> {
  const { args, cwd, env } = await prepareTrick(opts);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd,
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
