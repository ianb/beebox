// Generate the machine-owned fields of dapple.json from the same module
// the runner loads. A host can then read them without importing the figure.
import { defaultParams, figureSize } from "../core/figure-size.js";
import { compileFunction } from "node:vm";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { bundleEntry } from "../browser/bundle.js";
import { CliError } from "./errors.js";
import { tmpdir } from "node:os";
import { momentRun, validateManifest, type Manifest } from "./moments.js";
import { unsupportedMessage } from "../svg/coverage.js";
import { checkSvgMoment } from "./scene/svg-check.js";
import { teaRun } from "./tea-runtime/runner.js";
import { toTeaModule, type LoadedTeaModule } from "./tea-load.js";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The fields of dapple.json that come from the figure's module. A host that
 * loads figures its own way (its own bundler and import) writes these.
 */
export function manifestFacts(mod: LoadedTeaModule) {
  // The size at the default params. `fromParams` tells a host the figure's `size` is a function: with
  // other starting params (a moment's, a link's), ask for the size (`figureSize`) and do not assume this one.
  const { width, height, from } = figureSize(mod, defaultParams(mod.params));
  return {
    inputVersion: mod.inputVersion, accepts: mod.accepts,
    size: { width, height, ...(from === "params" && { fromParams: true as const }) }, images: Object.keys(mod.images ?? {}).toSorted(),
    sound: !!mod.sound, summary: !!mod.summary,
  };
}

/** Update the adjacent manifest, or check it without writing. Returns its path. */
export async function figureManifest(entry: string, options?: { out?: string | undefined; check?: boolean | undefined }): Promise<string> {
  const file = resolve(entry);
  const out = resolve(options?.out ?? join(dirname(file), "dapple.json"));
  const existing: unknown = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
  if (!record(existing)) throw new CliError({ detail: `${out} must be a JSON object` });
  validateManifest(existing);
  const hash = createHash("sha256");
  const bundle = await bundleEntry(file, {
    commonJS: true,
    dependencies(paths) {
      for (const path of paths.map((p) => relative(dirname(file), p)).toSorted()) {
        const bytes = readFileSync(resolve(dirname(file), path));
        hash.update(JSON.stringify([path, bytes.length])).update(bytes);
      }
    },
  });
  // Execute the exact bundle without entering Node's module cache. A data URL
  // repeats the entire bundle (including images) in every audited call site.
  const loaded = { exports: {} };
  compileFunction('"use strict";\n' + bundle, ["module"], { filename: file + ".cjs" })(loaded);
  const mod = toTeaModule(loaded.exports);

  const facts = manifestFacts(mod);
  const declared: Manifest = existing;
  if (declared.presentation?.soundtrack && facts.accepts?.time !== "always") throw new CliError({ detail: "a soundtrack requires accepts.time always" });
  const generated = { ...facts, digest: hash.update(JSON.stringify(facts)).digest("hex") };
  if (options?.check) {
    for (const [key, expected] of Object.entries(generated)) {
      if (!isDeepStrictEqual(existing[key], expected)) throw new CliError({ detail: `${out}: stale ${key}, expected ${JSON.stringify(expected)}, found ${JSON.stringify(existing[key])}` });
    }
  }
  await verifyMoments(file, { manifest: existing, module: mod, check: options?.check === true });
  if (!options?.check) {
    writeFileSync(out, JSON.stringify({ ...existing, ...generated }, null, 2) + "\n");
  }
  return out;
}

async function verifyMoments(file: string, a: { manifest: Manifest; module: LoadedTeaModule; check: boolean }): Promise<void> {
  const renderers = a.manifest.renderers;
  for (const name of Object.keys(a.manifest.moments ?? {})) {
    const recipe = momentRun(dirname(file), { ...a, name });
    if (!a.check) continue;
    for (const renderer of renderers?.checked ?? []) {
      const outDir = mkdtempSync(join(tmpdir(), "dapple-moment-"));
      try {
        const run = { ...recipe, module: a.module, sketchPath: file, outDir, every: 0, tickRate: 60 };
        if (renderer === "svg") {
          const unsupported = await checkSvgMoment(run);
          const unexpected = unsupported.filter(k => !renderers?.accepted?.includes(k));
          if (unexpected.length > 0) throw new CliError({ detail: `${name}: ${unexpected.map(unsupportedMessage).join(" ")}` });
          if (unsupported.length > 0) console.warn(`${name}: unsupported in SVG (accepted): ${unsupported.join(", ")}`);
        } else {
          const result = await teaRun(run);
          const errors = [...result.errors, ...result.errorLines];
          if (errors.length > 0 || !result.imageCount) throw new CliError({ detail: `${name}: GPU: ${errors.join("\n") || "no image"}` });
        }
      } finally {
        rmSync(outDir, { recursive: true, force: true });
      }
    }
  }
}
