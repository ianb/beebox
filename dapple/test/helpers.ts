import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TeaRunOptions } from "../src/headless/tea-runtime/runner.js";
import type { LoadedTeaModule } from "../src/headless/tea-load.js";

/** Fresh temp directory for a test run's out/ output. */
export function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), "dapple-"));
}

/** Build TeaRunOptions with sensible defaults, overridable per test. */
export function teaRunOptions(module: LoadedTeaModule, overrides: Partial<TeaRunOptions> & { outDir: string }): TeaRunOptions {
  return {
    module,
    sketchPath: "test.ts",
    ...(module.accepts?.time !== "none" && { ticks: 10 }),
    seed: 42,
    tickRate: 60,
    every: 30,
    inputs: [],
    inputsPath: undefined,
    ...overrides,
  };
}

/** Read every file in a directory into a name→bytes map (sorted by name). */
export function readDirBytes(dir: string): Map<string, Buffer> {
  const files = readdirSync(dir).toSorted();
  const out = new Map<string, Buffer>();
  for (const name of files) out.set(name, readFileSync(join(dir, name)));
  return out;
}

/** Read a transcript.md from an out/ directory. */
export function readTranscript(dir: string): string {
  return readFileSync(join(dir, "transcript.md"), "utf8");
}
