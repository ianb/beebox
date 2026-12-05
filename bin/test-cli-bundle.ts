import { build } from "esbuild";
import { join, relative, resolve } from "node:path";
import { REPO_ROOT } from "./test-graph.js";

const PACKAGE_ROOT = join(REPO_ROOT, "beebox");

/**
 * The repo files esbuild bundles into `beebox/dist/cli.mjs`.
 *
 * A test that execs the bundle has no import edge to anything in it, and the
 * bundle is not `src/cli/**`: `src/scripts/build-cli/build/bundle.ts` bundles `src/cli/entry/run.ts`
 * transitively, which reads 932 files across nearly every `src/` subtree. The
 * selector needs the real set to decide whether a change reaches such a test
 * (plan revision 2026-08-25, mechanism B). Mirrors that script's build options;
 * ~100ms.
 */
export async function cliBundleInputs(): Promise<Set<string>> {
  const result = await build({
    entryPoints: [join(PACKAGE_ROOT, "src/cli/entry/run.ts")],
    bundle: true,
    packages: "external",
    write: false,
    metafile: true,
    platform: "node",
    format: "esm",
    target: "node22",
    logLevel: "silent",
    absWorkingDir: REPO_ROOT,
  });
  const inputs = new Set<string>();
  for (const input of Object.keys(result.metafile.inputs)) {
    if (input.includes("node_modules")) continue;
    const rel = relative(REPO_ROOT, resolve(REPO_ROOT, input));
    if (!rel.startsWith("..")) inputs.add(rel);
  }
  return inputs;
}
