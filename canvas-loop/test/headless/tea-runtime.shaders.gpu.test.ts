// Shader effects in a headless run: every recorded frame compiles its shaders,
// so a compile error between captures still stops the run with its frame and
// step; shader text that keeps changing warns once; fixed shaders that arrive
// in a batch, or in batches far apart, do not.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing, View } from "../../src/core/tea.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

const code = (k: number): string => `fn shade(px: Pixel) -> vec3f {\n  return px.color.rgb * ${k.toFixed(3)};\n}`;

function sketch(shaders: (frame: number) => readonly string[]): ReturnType<typeof toTeaModule> {
  return toTeaModule({
    canvas: { width: 30, height: 30 },
    init: () => ({ frame: 0 }),
    update: (model: { frame: number }, msg: { type: string; frame?: number }) => (msg.type === "tick" ? { frame: msg.frame ?? 0 } : model),
    draw: (v: View, model: { frame: number }): Drawing => shaders(model.frame).map((c, i) => v.group({ name: `g${i}`, effects: { shader: { code: c } } }, v.rect(i, i, 10, 10, { fill: "#888" }))),
  });
}

test("a compile error on a frame that is not captured stops the run at that frame, in render", async () => {
  const dir = tmpDir();
  const broken = "fn shade(px: Pixel) -> vec3f {\n  return px.colour.rgb;\n}";
  const result = await teaRun(teaRunOptions(sketch((f) => (f === 3 ? [broken] : [code(1)])), { outDir: dir, frames: 8, every: 100 }));
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0] ?? "", /frame 3.*render/s);
  assert.match(result.errors[0] ?? "", /shader in group "g0": line 2: .*colour/);
});

test("shader text that changes every frame warns once, at frame 2 (three frames in a row)", async () => {
  const dir = tmpDir();
  await teaRun(teaRunOptions(sketch((f) => [code(f)]), { outDir: dir, frames: 8, every: 100 }));
  const transcript = readTranscript(dir);
  assert.equal(transcript.split("shader text keeps changing").length - 1, 1, transcript);
  assert.match(transcript, /new text in 3 frames in a row, the latest in group "g0"\)/);
});

test("a batch of fixed shaders, and such batches 20 frames apart, do not warn; 33 at once all compile", async () => {
  const dir = tmpDir();
  const batch = (f: number): readonly string[] => Array.from({ length: f >= 60 ? 33 : 5 }, (_, i) => code(f - (f % 20) + i / 100));
  const result = await teaRun(teaRunOptions(sketch((f) => (f < 2 ? [] : batch(f))), { outDir: dir, frames: 70, every: 100 }));
  assert.deepEqual(result.errors, []);
  assert.doesNotMatch(readTranscript(dir), /keeps changing/);
});
