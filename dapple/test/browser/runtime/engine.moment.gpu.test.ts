// A browser mount started at a manifest moment reaches the state the
// headless runner reaches for it: every example's every moment is run both
// ways, and the model and params each last draws from must be equal. The
// examples cover time (always and request, with sparse alarms), params,
// pointer inputs aimed by name, sequences with `advance` and `rest`, seeds
// and reduced motion. The browser side is the runtime with a recording
// surface (no canvas); headless renders on the GPU.
import { startSize } from "../../../src/browser/mount-size.js";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { before, test } from "node:test";
import { Runtime } from "../../../src/browser/runtime/engine.js";
import type { DrawSurface } from "../../../src/browser/runtime/engine.js";
import { momentStart } from "../../../src/browser/moment-start.js";
import type { DrawTools } from "../../../src/core/tea.js";
import type { TextMeasurer } from "../../../src/core/text/measure.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { momentRun, readManifest } from "../../../src/headless/moments.js";
import { toTeaModule } from "../../../src/headless/tea-load.js";
import type { LoadedTeaModule } from "../../../src/headless/tea-load.js";
import { teaRun } from "../../../src/headless/tea-runtime/runner.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";
import { preloadImages } from "../../../src/scene/images/preload.js";
import { decodeHeadless } from "../../../src/headless/tea-runtime/image-decode.js";
import { tmpDir } from "../../helpers.js";
import { registerSketchImports } from "../../../src/headless/sketch-imports.js";

registerSketchImports();

const EXAMPLES = fileURLToPath(new URL("../../../src/examples/", import.meta.url));

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

interface Seen {
  model: unknown;
  params: unknown;
}

/** `module` with a `draw` that notes what it was last given. */
function spied(module: LoadedTeaModule): { module: LoadedTeaModule; last: () => Seen | undefined } {
  let last: Seen | undefined;
  return {
    module: {
      ...module,
      draw: (...[d, model, params]) => {
        last = { model, params: { ...params } };
        return module.draw(d, model, params);
      },
    },
    last: () => last,
  };
}

async function browserState(module: LoadedTeaModule, { dir, name }: { dir: string; name: string }): Promise<Seen | undefined> {
  const manifest = readManifest(dir);
  const recipe = manifest.moments?.[name];
  const inputs: unknown = recipe?.inputs === undefined ? undefined : JSON.parse(readFileSync(join(dir, recipe.inputs), "utf8"));
  const start = momentStart(module, { moment: name, momentInputs: inputs, manifest }) ?? assert.fail("no start");
  const size = startSize(module, start.initialParams);
  const images = (await preloadImages(module.images, { decode: decodeHeadless })) ?? new Map();
  const spy = spied(module);
  const measure = text ?? assert.fail("no text measurer");
  let now: Parameters<DrawSurface["draw"]>[1] = {};
  const recorder = new SceneRecorder(size, { text: measure, seed: start.seed, images, params: { decl: module.params, values: () => now } });
  const record = (...[model, params]: [unknown, Parameters<DrawSurface["draw"]>[1]]) => {
    now = params;
    return recorder.record((d: DrawTools) => spy.module.draw(d, model, params)).scene;
  };
  const surface: DrawSurface = {
    textMeasure: {
      width: (content, options) => measure.width(content, options),
      bounds: (...[content, box, options]) => measure.place(content, { box, options: options ?? {}, where: { transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, pixelRatio: 1, canvas: size } }).bounds,
    },
    forgetTextWidths: () => {},
    draw: (model, params) => ({ placements: new Map(), scene: record(model, params) }),
    recordScene: (model, params) => record(model, params),
  };
  const { script, seed, initialParams, reducedMotion, ...clock } = start;
  const { size: _size, ...rest } = module;
  new Runtime({ module: { ...rest, size }, surface: () => surface, seed, initialParams, reducedMotion, script, ...clock, onCompletedTicks: () => {}, onLog: () => {} });
  return spy.last();
}

async function headlessState(module: LoadedTeaModule, { dir, name }: { dir: string; name: string }): Promise<Seen | undefined> {
  const spy = spied(module);
  const run = momentRun(dir, { module: spy.module, manifest: readManifest(dir), name });
  const result = await teaRun({ ...run, module: spy.module, sketchPath: join(dir, "figure.ts"), outDir: tmpDir(), tickRate: 60, every: 0, snapshotsOnly: true });
  assert.deepEqual(result.errors, []);
  return spy.last();
}

for (const example of readdirSync(EXAMPLES)) {
  const dir = join(EXAMPLES, example);
  const moments = Object.keys(readManifest(dir).moments ?? {});
  for (const name of moments) {
    test(`${example}: a mount started at "${name}" is in the headless run's state`, async () => {
      const imported: Record<string, unknown> = await import(join(dir, "figure.ts"));
      const module = toTeaModule(imported);
      const headless = await headlessState(module, { dir, name });
      const browser = await browserState(module, { dir, name });
      assert.ok(headless !== undefined && browser !== undefined);
      assert.deepEqual(browser.params, headless.params);
      assert.deepEqual(browser.model, headless.model);
    });
  }
}
