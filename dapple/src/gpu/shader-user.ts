// Author-written shader effects (`effects.shader`) on the GPU: each generated
// source compiled once per device before the frame that needs it (`prepare`),
// kept while used, and drawn as one effect pass (`encode`). Pipelines are
// keyed by source text, so changing values go through `inputs` and do not
// compile. Headless, a compile error stops the run naming the group and the
// author's line; in the browser, the group draws without its shader and the
// console says why. Testing mode flags a pixel whose loops hit the limit.
import type { ShaderEffect } from "../core/tea.js";
import { SketchUsageError } from "../core/errors.js";
import { det } from "../scene/mat.js";
import type { Mat } from "../scene/nodes.js";
import { guardLoops, inputLayout } from "../scene/shader-source.js";
import { GpuRenderError } from "../scene/errors.js";
import { ErrorScopes } from "./error-scopes.js";
import type { Frame } from "./frame.js";
import { runStage } from "./fx.js";
import type { Job, R } from "./jobs.js";
import type { ShaderSite } from "./readback.js";
import { heightOf, widthOf } from "./jobs.js";
import { HEADER_LINES, moduleText } from "./shader-user-wgsl.js";

/** A shader stage as planned: its generated source (the cache key), packed inputs, and device pixel → local. */
export interface ShaderPlan {
  readonly source: string;
  readonly values: Float32Array<ArrayBuffer>;
  readonly toLocal: Mat;
}

/** A shader the scene uses, and where, for messages. */
export interface FoundShader {
  readonly source: string;
  readonly where: string;
}

/** A compile error at the author's lines. */
export class ShaderCompileError extends SketchUsageError {
  override name = "ShaderCompileError";
  constructor(a: { where: string; messages: readonly string[] }) {
    super({ detail: `shader in ${a.where}: ${a.messages.join("; ")}` });
  }
}

const units = new Map<string, { source: string; pack: (inputs: ShaderEffect["inputs"]) => Float32Array<ArrayBuffer> }>();

/** The generated source of `effect` (its inputs struct, then its guarded code) and its packed inputs. Memoized by code and input types. */
export function shaderUnit(effect: ShaderEffect): { source: string; values: Float32Array<ArrayBuffer> } {
  const types = Object.entries(effect.inputs ?? {}).map(([k, v]) => `${k}:${typeof v === "number" ? 1 : v.length}`);
  const key = `${types.join(",")}\n${effect.code}`;
  let unit = units.get(key);
  if (unit === undefined) {
    const layout = inputLayout(effect.inputs);
    unit = { source: `${layout.struct}\n${guardLoops(effect.code)}`, pack: layout.pack };
    if (units.size >= 256) units.clear();
    units.set(key, unit);
  }
  return { source: unit.source, values: unit.pack(effect.inputs) };
}

/** A message at module line `n`, at the author's line. */
function authorLine(n: number, text: string): string {
  const line = n - HEADER_LINES;
  if (line >= 1) return `line ${line}: ${text}`;
  return line === 0 ? `in \`inputs\`: ${text}` : text;
}

type Compiled = { readonly pipe: GPURenderPipeline } | { readonly error: readonly string[] };

/** Idle sources kept beyond this many are dropped, least recently used first. */
const KEEP_IDLE = 32;
/** A source is idle once it has not been used for this many frames. */
const IDLE_AFTER = 2;
/** This many frames in a row bringing new shader text warn. */
const CHURN_FRAMES = 3;

/** The shader pipelines of one device. */
export class ShaderPasses {
  readonly #device: GPUDevice;
  readonly #layout: GPUPipelineLayout;
  readonly #flags: GPUBindGroupLayout | undefined;
  readonly #o: { readonly drop: boolean; readonly off: () => boolean; readonly ran: () => void };
  readonly #cache = new Map<string, { result: Compiled; used: number }>();
  readonly #seen = new Set<string>();
  #frame = 0;
  #run = 0;
  #churned = false;
  /** `prepare` ran for the frame about to be drawn. */
  #prepared = false;

  /** `testing` compiles the flag-writing variant; `drop` (the browser) draws without a shader that fails to compile; `off` turns every shader off; `ran` hears each one drawn. */
  constructor(device: GPUDevice, o: { f0: GPUBindGroupLayout; f1: GPUBindGroupLayout; testing: boolean; drop: boolean; off?: () => boolean; ran?: () => void }) {
    this.#device = device;
    this.#flags = o.testing ? device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "storage" } }] }) : undefined;
    this.#layout = device.createPipelineLayout({ bindGroupLayouts: this.#flags === undefined ? [o.f0, o.f1] : [o.f0, o.f1, this.#flags] });
    this.#o = { drop: o.drop, off: o.off ?? (() => false), ran: o.ran ?? (() => {}) };
  }

  /** Whether lowering keeps a shader stage with `source`: compiled, and shaders not turned off. */
  usable(source: string): boolean {
    if (this.#o.off()) return false;
    const hit = this.#cache.get(source);
    // Only a recorded failure is dropped (the browser); a source never prepared is the caller's mistake.
    if (hit === undefined) throw new GpuRenderError({ detail: "a shader effect reached drawing without being prepared (call `prepare` before `present`)" });
    if ("error" in hit.result && !this.#o.drop) throw new GpuRenderError({ detail: "a shader effect that failed to compile reached drawing" });
    return "pipe" in hit.result;
  }

  /**
   * Compile every source in `found` not compiled yet, before the frame draws. Each frame starts a new cache frame
   * (idle sources are trimmed; new text counts toward the churn warning, returned once): `by: "prepare"` always,
   * `by: "frame"` (a renderer's own frame) unless `prepare` just ran for it. Throws `ShaderCompileError` unless
   * failures drop.
   */
  async prepare(found: readonly FoundShader[], a: { by: "prepare" | "frame" }): Promise<string[]> {
    const tick = a.by === "prepare" || !this.#prepared;
    this.#prepared = a.by === "prepare";
    if (this.#o.off()) return [];
    if (tick) this.#frame++;
    const warnings = tick ? this.#churn(found) : [];
    const fresh = new Map<string, string>();
    for (const s of found) {
      const hit = this.#cache.get(s.source);
      if (hit === undefined) fresh.set(s.source, s.where);
      else hit.used = this.#frame;
    }
    // Each module is made inside its own scope, pushed and popped in one synchronous step (error-scopes.ts).
    const made = [...fresh].map(([source, where]) => {
      const scopes = new ErrorScopes(this.#device);
      scopes.push(["validation"]);
      const module = this.#device.createShaderModule({ code: moduleText(source, this.#flags !== undefined) });
      return { source, where, module, popped: scopes.popAll() };
    });
    const results = await Promise.all(made.map(async (m) => ({ ...m, result: await this.#compile(m) })));
    for (const r of results) this.#cache.set(r.source, { result: r.result, used: this.#frame });
    if (tick) this.#trim();
    for (const r of results) if (this.#o.drop && "error" in r.result) console.warn(`dapple: the shader in ${r.where} did not compile here, so it draws without it: ${r.result.error.join("; ")} (docs/effect-shader.md#pixels-inputs-and-limits)`);
    if (this.#o.drop) return warnings;
    for (const s of found) {
      const hit = this.#cache.get(s.source);
      if (hit !== undefined && "error" in hit.result) throw new ShaderCompileError({ where: s.where, messages: hit.result.error });
    }
    return warnings;
  }

  async #compile(m: { module: GPUShaderModule; popped: Promise<GPUError[]> }): Promise<Compiled> {
    const [errors, info] = await Promise.all([m.popped, m.module.getCompilationInfo()]);
    const messages = info.messages.filter((x) => x.type === "error").map((x) => authorLine(x.lineNum, x.message));
    if (messages.length > 0) return { error: messages };
    if (errors.length > 0) return { error: errors.map((e) => e.message) };
    try {
      const pipe = await this.#device.createRenderPipelineAsync({ layout: this.#layout, vertex: { module: m.module, entryPoint: "cl_vs" }, fragment: { module: m.module, entryPoint: "cl_fs", targets: [{ format: "rgba8unorm" }] } });
      return { pipe };
    } catch (error) {
      return { error: [error instanceof Error ? error.message : String(error)] };
    }
  }

  /** Count frames in a row that bring text never seen; warn once when they reach `CHURN_FRAMES`. */
  #churn(found: readonly FoundShader[]): string[] {
    const fresh = found.filter((s) => !this.#seen.has(s.source));
    this.#run = fresh.length > 0 ? this.#run + 1 : 0;
    if (this.#seen.size > 4096) this.#seen.clear();
    for (const s of fresh) this.#seen.add(s.source);
    const last = fresh.at(-1);
    if (this.#run < CHURN_FRAMES || this.#churned || last === undefined) return [];
    this.#churned = true;
    return [`shader text keeps changing (new text in ${this.#run} frames in a row, the latest in ${last.where}). Each new text compiles a pipeline, which stalls a frame: pass changing values as \`inputs\`, not in \`code\` (docs/effect-shader.md#pixels-inputs-and-limits)`];
  }

  /** Drop sources idle for `IDLE_AFTER` frames, least recently used first, while more than `KEEP_IDLE` are idle. */
  #trim(): void {
    const idle = [...this.#cache].filter(([, e]) => e.used <= this.#frame - IDLE_AFTER).toSorted((x, y) => x[1].used - y[1].used);
    for (const [source] of idle.slice(0, Math.max(0, idle.length - KEEP_IDLE))) this.#cache.delete(source);
  }

  /** Sources compiled and kept, for tests. */
  get kept(): number {
    return this.#cache.size;
  }

  /** Testing mode: a zeroed flag slot for each job with a shader this frame (the buffer joins `temp`), and each slot's site. */
  flagsFor(jobs: readonly Job[], a: { temp: GPUBuffer[] }): { frame: Frame["shaderFlags"]; buffer: GPUBuffer; where: ShaderSite[] } | undefined {
    const shaded = jobs.filter((j) => j.fx?.shader !== undefined);
    if (this.#flags === undefined || shaded.length === 0) return undefined;
    const buffer = this.#device.createBuffer({ size: Math.max(16, 4 * shaded.length), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    a.temp.push(buffer);
    const group = this.#device.createBindGroup({ layout: this.#flags, entries: [{ binding: 0, resource: { buffer } }] });
    const where = shaded.map((j) => ({ key: j.src?.key ?? j.name, label: j.src?.label ?? j.name }));
    return { frame: { slots: new Map(shaded.map((j, i) => [j, i])), group }, buffer, where };
  }

  /** Draw `plan` over layer `src` (device rectangle `rect`); `slot` is its testing-mode flag. Returns the result; `src` stays the caller's. */
  encode(plan: ShaderPlan, a: { f: Frame; src: GPUTexture; rect: R; slot: number }): GPUTexture {
    const hit = this.#cache.get(plan.source);
    if (hit === undefined || !("pipe" in hit.result)) throw new GpuRenderError({ detail: "a shader effect that did not compile reached drawing" });
    this.#o.ran();
    const t = plan.toLocal;
    const { x0, y0 } = a.rect;
    // Layer texel → device pixel (+ x0, y0) → local.
    const fields = [t[0], t[1], t[2], t[3], t[0] * x0 + t[2] * y0 + t[4], t[1] * x0 + t[3] * y0 + t[5], Math.sqrt(Math.abs(det(t))), a.slot];
    const extra = a.f.shaderFlags?.group;
    return runStage({ pipe: hit.result.pipe, fields, inputs: [a.src], kernel: plan.values, taps: 1, ...(extra === undefined ? {} : { extra }) }, { f: a.f, w: widthOf(a.rect), h: heightOf(a.rect) });
  }
}
