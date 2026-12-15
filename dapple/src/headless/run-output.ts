// A run owns its output before checking types or loading the figure.
// A setup failure must never send the reader to evidence from an older run.
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { CliError } from "./errors.js";

interface Destination {
  outDir: string;
  sketchPath: string | undefined;
  inputsPath: string | undefined;
}

function setupError(outDir: string, error: unknown): void {
  const transcript = join(outDir, "transcript.md");
  // Keep the full no-adapter transcript or a render completed before a checkpoint failed.
  if (existsSync(transcript)) return;
  const message = error instanceof Error ? error.message : String(error);
  writeFileSync(transcript, `# dapple transcript\n\nerror in setup: ${message}\n`, { flag: "wx" });
}

/** An output directory must never be a file, a symlink, or contain an input or the working directory. */
function checkDestination(dest: Destination): string {
  const out = resolve(dest.outDir);
  const entry = lstatSync(out, { throwIfNoEntry: false });
  if (entry === undefined) return out;
  if (!entry.isDirectory()) throw new CliError({ detail: `--out must be a dedicated directory: ${out}` });
  const real = realpathSync(out);
  const prefix = real.endsWith(sep) ? real : real + sep;
  for (const path of [process.cwd(), dest.sketchPath, dest.inputsPath]) {
    if (path === undefined) continue;
    const input = existsSync(path) ? realpathSync(path) : resolve(path);
    if (input === real || input.startsWith(prefix) || resolve(path).startsWith(out + sep)) {
      throw new CliError({ detail: `choose a dedicated --out directory outside the inputs: refusing to empty ${out}` });
    }
  }
  return out;
}

/** Malformed arguments: invalidate only a previous run's transcript and snapshots. */
export function failedArguments(dest: Destination, error: unknown): void {
  const dir = checkDestination(dest);
  if (!existsSync(dir)) return;
  const artifacts = readdirSync(dir).filter((file) => file === "transcript.md" || /^tick-\d+.*\.(?:png|svg)$/u.test(file));
  if (artifacts.length === 0) return;
  for (const file of artifacts) rmSync(join(dir, file));
  setupError(dir, error);
}

export async function withRunOutput<T>(dest: Destination, run: () => Promise<T>): Promise<T> {
  const out = checkDestination(dest);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  try {
    return await run();
  } catch (error) {
    setupError(out, error);
    throw error;
  }
}
