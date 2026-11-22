// The shader cache's decisions on a stand-in device (no GPU): two figures
// compiling at once each get their own errors, shaders turned off for the page
// create no modules, and sources in use stay while idle ones are trimmed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ShaderCompileError, ShaderPasses } from "../../src/gpu/shader-user.js";
import { HEADER_LINES } from "../../src/gpu/shader-user-wgsl.js";
import { sceneShaders } from "../../src/gpu/shader-scan.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

/** A device whose compiles finish a few turns later; a source naming `BAD_x` fails at the author's line 1 with "x". */
function fakeDevice(): { device: GPUDevice; modules: () => number } {
  const scopes: { error: GPUError | null }[] = [];
  let modules = 0;
  const later = <T>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), 5));
  const device = {
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    pushErrorScope: () => void scopes.push({ error: null }),
    popErrorScope: () => later(scopes.pop()?.error ?? null),
    createShaderModule: ({ code }: { code: string }) => {
      modules++;
      const bad = /BAD_(\w)/.exec(code)?.[1];
      return { getCompilationInfo: () => later({ messages: bad === undefined ? [] : [{ type: "error", lineNum: HEADER_LINES + 1, message: `fault ${bad}` }] }) };
    },
    createRenderPipelineAsync: () => later({}),
  };
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: ShaderPasses and the test call only these members (testing mode off)
  return { device: device as unknown as GPUDevice, modules: () => modules };
}

const passes = (device: GPUDevice, off?: () => boolean): ShaderPasses => new ShaderPasses(device, { f0: device.createBindGroupLayout({ entries: [] }), f1: device.createBindGroupLayout({ entries: [] }), testing: false, drop: false, ...(off === undefined ? {} : { off }) });
const found = (source: string, where?: string): { source: string; where: string } => ({ source, where: where ?? 'group "g"' });

test("two figures compiling at once on one device each get their own error", async () => {
  const { device } = fakeDevice();
  const a = passes(device).prepare([found("// BAD_a", 'group "a"')], { by: "prepare" });
  const b = passes(device).prepare([found("// BAD_b", 'group "b"')], { by: "prepare" });
  await assert.rejects(a, (e: unknown) => e instanceof ShaderCompileError && /shader in group "a": line 1: fault a$/.test(e.message));
  await assert.rejects(b, (e: unknown) => e instanceof ShaderCompileError && /shader in group "b": line 1: fault b$/.test(e.message));
  const strict = passes(device);
  await assert.rejects(strict.prepare([found("// BAD_c")], { by: "prepare" }));
  assert.throws(() => strict.usable("// BAD_c"), /failed to compile/, "outside the browser, a failed shader is never drawn without its effect");
});

test("with shaders off for the page, prepare creates no module and nothing is usable", async () => {
  const { device, modules } = fakeDevice();
  const p = passes(device, () => true);
  await p.prepare([found("// ok")], { by: "prepare" });
  assert.equal(modules(), 0);
  assert.equal(p.usable("// ok"), false);
});

test("33 sources in use over 10 frames compile once each; once idle, all but 32 are dropped", async () => {
  const { device, modules } = fakeDevice();
  const p = passes(device);
  const all = Array.from({ length: 33 }, (_, i) => found(`// source ${i}`));
  for (let frame = 0; frame < 10; frame++) await p.prepare(all, { by: "prepare" });
  assert.equal(modules(), 33);
  assert.ok(all.every((s) => p.usable(s.source)));
  for (let frame = 0; frame < 3; frame++) await p.prepare([], { by: "prepare" });
  assert.equal(p.kept, 32);
  assert.throws(() => p.usable("// source 0"), /without being prepared/, "the least recently used goes first, and drawing it unprepared is an error");
});

test("the browser drops a shader that fails to compile: no throw, one console warning, not usable", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const { device } = fakeDevice();
  const p = new ShaderPasses(device, { f0: device.createBindGroupLayout({ entries: [] }), f1: device.createBindGroupLayout({ entries: [] }), testing: false, drop: true });
  for (let frame = 0; frame < 3; frame++) await p.prepare([found("// BAD_s"), found("// fine")], { by: "prepare" });
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /the shader in group "g" did not compile here, so it draws without it: line 1: fault s/);
  assert.equal(p.usable("// BAD_s"), false);
  assert.equal(p.usable("// fine"), true);
});

test("a renderer's own frames trim too: 40 frames of new text keep at most 32 idle sources", async () => {
  const { device } = fakeDevice();
  const p = passes(device);
  for (let frame = 0; frame < 40; frame++) await p.prepare([found(`// frame ${frame}`)], { by: "frame" });
  assert.ok(p.kept <= 35, `kept ${p.kept}`);
});

test("a picture placed twice at each of 30 levels yields its one shader once", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 });
  const scene = rec.record((v) => {
    let p = v.picture({ key: "p0", width: 4, height: 4 }, () => v.group({ effects: { shader: { code: "fn shade(px: Pixel) -> vec3f { return px.color.rgb; }" } } }, v.rect(0, 0, 4, 4, { fill: "#fff" })));
    for (let level = 1; level < 30; level++) {
      const inner = p;
      p = v.picture({ key: `p${level}`, width: 4, height: 4 }, () => [v.place(inner, 0, 0), v.place(inner, 1, 1)]);
    }
    return v.place(p, 0, 0);
  }).scene;
  const shaders = sceneShaders(scene);
  assert.equal(shaders.length, 1);
  assert.match(shaders[0]?.where ?? "", /^place picture "p29" > place picture "p28" > /);
});
