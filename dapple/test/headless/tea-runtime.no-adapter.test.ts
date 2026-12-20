// No GPU adapter: a scene run writes its transcript (the header and the
// failure line), then throws `NoGpuAdapterError` naming that transcript; no
// tick is written. The GPU entry here is a stand-in whose `requestAdapter`
// finds none, so this file opens no real device.
import assert from "node:assert/strict";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { openOn } from "../../src/device/browser.js";
import { NoGpuAdapterError } from "../../src/scene/errors.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

/** A GPU entry with no adapter, as Dawn is on a machine with no usable Vulkan driver. */
const noAdapters = { requestAdapter: (): Promise<null> => Promise.resolve(null) };

test("no GPU adapter: the transcript is written, then NoGpuAdapterError names it; no tick is written", async () => {
  const module = toTeaModule({ accepts: { time: "always" }, size: { width: 40, height: 30 }, init: () => ({}), update: (m: object) => m, draw: () => null });
  const outDir = tmpDir();
  const unusedColors = (): never => assert.fail("colors are not parsed without an adapter");
  const unusedRaster = (): never => assert.fail("glyphs are not drawn without an adapter");
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: openOn calls only requestAdapter before it finds none
  const openGpu = () => openOn(noAdapters as unknown as GPU, { colors: unusedColors, raster: unusedRaster, timestamps: false });
  const error: unknown = await teaRun(teaRunOptions(module, { outDir, ticks: 3, openGpu })).then(
    () => assert.fail("the run should throw"),
    (e: unknown) => e,
  );
  assert.ok(error instanceof NoGpuAdapterError, `the class (got ${String(error)})`);
  assert.equal(error.transcriptPath, join(outDir, "transcript.md"));
  assert.match(error.message, /possible causes: .*Vulkan driver/iu);
  assert.deepEqual(readdirSync(outDir), ["transcript.md"], "no tick is written");
  const transcript = readTranscript(outDir);
  assert.match(transcript, /^# dapple transcript\n/u);
  assert.match(transcript, /^- logical size: 40x30$/mu);
  assert.match(transcript, /^- today: 2026-01-01$/mu, "the header names the run's date: the default without --date");
  assert.match(transcript, /^error in setup: NoGpuAdapterError: no GPU adapter: /mu);
});

test("a figure with no size export runs at 400×300, and the transcript says that is the default and how to set one", async () => {
  const module = toTeaModule({ draw: () => null });
  const outDir = tmpDir();
  const unused = (): never => assert.fail("nothing is drawn without an adapter");
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: openOn calls only requestAdapter before it finds none
  const openGpu = () => openOn(noAdapters as unknown as GPU, { colors: unused, raster: unused, timestamps: false });
  await assert.rejects(teaRun(teaRunOptions(module, { outDir, openGpu })), NoGpuAdapterError);
  assert.match(readTranscript(outDir), /^- logical size: 400x300 \(the default: the figure exports no size; set it with export const size = \{ width, height \}\)$/mu);
});

test("a programmatic run replaces old output even when the options fail validation", async () => {
  const outDir = tmpDir();
  writeFileSync(join(outDir, "transcript.md"), "old");
  writeFileSync(join(outDir, "tick-0000.png"), "old");
  const module = toTeaModule({ accepts: {}, init: () => ({}), update: (m: object) => m, draw: () => null });
  await assert.rejects(teaRun(teaRunOptions(module, { outDir, tickRate: 0 })), /positive number/u);
  assert.deepEqual(readdirSync(outDir), ["transcript.md"]);
  assert.match(readTranscript(outDir), /tickRate must be a positive number/u);
});
