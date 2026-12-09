// `node --import tsx src/headless/with-gpu.ts <cmd…>`: run a GPU-heavy
// command (the CLI, the GPU tests, the examples check) under a machine-wide
// GPU lock when one exists, so it does not overlap other heavy GPU work on
// the same machine.
//
// The lock is whatever executable DAPPLE_GPU_WRAPPER names (it is run as
// `<wrapper> <cmd…>`). Unset, a checkout inside the beebox monorepo uses the
// monorepo's `bin/with-gpu`; anywhere else the command runs directly.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { constants } from "node:os";
import { resolve } from "node:path";

const MONOREPO_WRAPPER = resolve(import.meta.dirname, "../../../bin/with-gpu");

function wrapper(): string | undefined {
  const named = process.env["DAPPLE_GPU_WRAPPER"];
  if (named !== undefined && named !== "") return named;
  return existsSync(MONOREPO_WRAPPER) ? MONOREPO_WRAPPER : undefined;
}

const argv = process.argv.slice(2);
const [command, ...rest] = argv;
if (command === undefined) {
  console.error("usage: with-gpu.ts <command> [args…]");
  process.exitCode = 2;
} else {
  const lock = wrapper();
  const child = lock === undefined ? spawn(command, rest, { stdio: "inherit" }) : spawn(lock, argv, { stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
  child.on("error", (e) => {
    console.error(`with-gpu: could not start ${lock ?? command}: ${e.message}`);
    process.exitCode = 127;
  });
  child.on("exit", (code, signal) => {
    process.exitCode = code ?? (signal === null ? 1 : 128 + constants.signals[signal]);
  });
}
