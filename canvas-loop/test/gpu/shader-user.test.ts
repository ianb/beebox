// The shader cache's decisions on a stand-in device (no GPU): two figures
// compiling at once each get their own errors, shaders turned off for the page
// create no modules, and sources in use stay while idle ones are trimmed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ShaderCompileError, ShaderPasses } from "../../src/gpu/shader-user.js";
import { HEADER_LINES } from "../../src/gpu/shader-user-wgsl.js";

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
  const a = passes(device).prepare([found("// BAD_a", 'group "a"')], { tick: true });
  const b = passes(device).prepare([found("// BAD_b", 'group "b"')], { tick: true });
  await assert.rejects(a, (e: unknown) => e instanceof ShaderCompileError && /shader in group "a": line 1: fault a$/.test(e.message));
  await assert.rejects(b, (e: unknown) => e instanceof ShaderCompileError && /shader in group "b": line 1: fault b$/.test(e.message));
});

test("with shaders off for the page, prepare creates no module and nothing is usable", async () => {
  const { device, modules } = fakeDevice();
  const p = passes(device, () => true);
  await p.prepare([found("// ok")], { tick: true });
  assert.equal(modules(), 0);
  assert.equal(p.usable("// ok"), false);
});

test("33 sources in use over 10 frames compile once each; once idle, all but 32 are dropped", async () => {
  const { device, modules } = fakeDevice();
  const p = passes(device);
  const all = Array.from({ length: 33 }, (_, i) => found(`// source ${i}`));
  for (let frame = 0; frame < 10; frame++) await p.prepare(all, { tick: true });
  assert.equal(modules(), 33);
  assert.ok(all.every((s) => p.usable(s.source)));
  for (let frame = 0; frame < 3; frame++) await p.prepare([], { tick: true });
  assert.equal(p.kept, 32);
  assert.equal(p.usable("// source 0"), false, "the least recently used goes first");
});

test("the browser drops a shader that fails to compile: no throw, one console warning, not usable", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const { device } = fakeDevice();
  const p = new ShaderPasses(device, { f0: device.createBindGroupLayout({ entries: [] }), f1: device.createBindGroupLayout({ entries: [] }), testing: false, drop: true });
  for (let frame = 0; frame < 3; frame++) await p.prepare([found("// BAD_s"), found("// fine")], { tick: true });
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /the shader in group "g" did not compile here, so it draws without it: line 1: fault s/);
  assert.equal(p.usable("// BAD_s"), false);
  assert.equal(p.usable("// fine"), true);
});
