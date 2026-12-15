#!/usr/bin/env node
// dapple <command> …: the CLI (`dapple help`), runnable from any project that
// installs @ianb/dapple. The package ships TypeScript source, so this launcher
// registers tsx and imports the CLI's entry, src/headless/cli/main.ts.
//
// GPU lock: when DAPPLE_GPU_WRAPPER names an executable (AGENTS.md, "GPU"),
// the launcher re-runs itself under it, as src/headless/with-gpu.sh does for
// `pnpm cli`; DAPPLE_GPU_LOCKED marks the run that already holds the lock.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const wrapper = process.env.DAPPLE_GPU_WRAPPER ?? "";
if (wrapper !== "" && process.env.DAPPLE_GPU_LOCKED !== "1") {
  const self = fileURLToPath(import.meta.url);
  const child = spawnSync(wrapper, [process.execPath, self, ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, DAPPLE_GPU_LOCKED: "1" },
  });
  if (child.error) {
    console.error(`dapple: cannot run DAPPLE_GPU_WRAPPER (${wrapper}): ${child.error.message}`);
    process.exit(1);
  }
  process.exit(child.status ?? 1);
}

const { register } = await import("tsx/esm/api");
register({ tsconfig: fileURLToPath(new URL("../tsconfig.json", import.meta.url)) });
await import(new URL("../src/headless/cli/main.ts", import.meta.url).href);
