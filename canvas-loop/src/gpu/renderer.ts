// The GPU renderer: a scene in, a premultiplied RGBA layer out. Per frame it
// lowers the scene to jobs, accumulates every shape's coverage in the atlas,
// lays brushed marks in the mark atlas and glyphs on glyph pages, encodes jobs
// children first (one texture each), and submits once. Brush expansions,
// rasterized glyphs and `pixels` images are kept between frames while used.
import { BrushExpander } from "../scene/brush/expand.js";
import type { Prepared } from "../scene/brush/expand.js";
import type { GpuHandle } from "../device/open.js";
import { GpuRenderError } from "../scene/errors.js";
import type { Scene } from "../scene/nodes.js";
import { CoverageAtlas } from "./atlas.js";
import { encodeJob } from "./draws.js";
import type { Frame, FrameStats, SubmittedFrame } from "./frame.js";
import { emptyStats } from "./frame.js";
import { GlyphCache, GlyphWatch } from "./glyphs.js";
import { ImageCache } from "./images.js";
import { buildClipPages } from "./clip-pages.js";
import { drawnItems, heightOf, packablesOf, postOrder, widthOf } from "./jobs.js";
import { chargeDrawn } from "./work-sources.js";
import { Lowering } from "./lower.js";
import { MarkAtlas } from "./mark-atlas.js";
import type { Pipelines } from "./pipelines.js";
import { makePipelines } from "./pipelines.js";
import { TexturePool } from "./pool.js";
import { BufferArena } from "./arena.js";
import { BindGroups } from "./bind-groups.js";
import { SmearPass } from "./smear.js";
import { readBrushPass } from "./brush-pass.js";
import type { BrushJob, BrushOutputs, InstanceOutputs, StripOutputs } from "./brush-pass.js";
import { DAB_FLOATS, SAMPLE_FLOATS } from "./shader-brush.js";
import { RUN_FLOATS } from "./shader-bristle.js";
import { PainterlyPasses } from "./painterly.js";
import { LightPass } from "./light.js";
import type { GpuTimes } from "./timing.js";
import { PassTimer } from "./timing.js";
import { KeptValues } from "./geometry-cache.js";
import { RasterCache } from "./rasters.js";
import { Meshes } from "./meshes.js";
import type { PictureVersion } from "../scene/nodes.js";
import type { R } from "./jobs.js";
import { ErrorScopes } from "./error-scopes.js";
import type { MarkPeak, PeakPlan } from "./peaks.js";
import { bindPeaks, copyPeaks, peaksOf, planPeaks, readPeaks } from "./peaks.js";
import { WorkTally } from "./work.js";
import { ShaderPasses } from "./shader-user.js";
import { sceneShaders } from "./shader-scan.js";
import type { Encoded, Pixels, ShaderSite } from "./readback.js";
import { limitsOf, readPixels } from "./readback.js";


export type { MarkPeak } from "./peaks.js";
export type { Budget, Counter, Share, Source, Work } from "./budget.js";
export { COUNTERS, CostWatch, MAX_PICTURE_KEYS, TileRetries, budgetFor, emptyWork } from "./budget.js";
export type { FrameStats, SubmittedFrame } from "./frame.js";
export type { Pixels } from "./readback.js";
export { ShaderCompileError } from "./shader-user.js";
export { ITERATION_LIMIT } from "./shader-user-wgsl.js";
export { readsSurroundings } from "./picture-reads.js";
export type { GpuTimes } from "./timing.js";
/** A picture tile drawn this frame, kept once the frame has succeeded. */
interface NewTile {
  readonly version: PictureVersion;
  readonly key: string;
  readonly rect: R;
  readonly tex: GPUTexture;
}

export class GpuRenderer {
  readonly #gpu: GpuHandle;
  readonly #pool: TexturePool;
  readonly #arena: BufferArena;
  readonly #groups: BindGroups;
  readonly #pipes: Pipelines;
  readonly #atlas: CoverageAtlas;
  readonly #marks: MarkAtlas;
  readonly #smear: SmearPass;
  readonly #painterly: PainterlyPasses;
  readonly #light: LightPass;
  readonly #shaders: ShaderPasses;
  readonly #expander: BrushExpander;
  readonly #kept: KeptValues;
  readonly #rasters: RasterCache;
  readonly #glyphs: GlyphCache;
  readonly #images: ImageCache;
  readonly #mesh: Meshes;
  readonly #timer: PassTimer | undefined;
  readonly #measurePeaks: boolean;
  readonly #fullBlur: boolean;
  /** Headless testing mode: whether a font has no glyph for a character, asked of the glyph atlas's rasterizer. */
  readonly glyphMissing: GlyphWatch["missing"];
  /** Testing mode (`peaks`): each brushed mark's strength in the last frame `render` drew. */
  peaks: readonly MarkPeak[] = [];
  /** Testing mode: the groups and shapes whose shader loops hit `ITERATION_LIMIT` in the last frame `render` drew. */
  shaderLimits: readonly ShaderSite[] = [];
  /** Counts from the last frame. */
  stats: FrameStats = emptyStats();
  /** GPU time per pass kind in the last frame, when timing. */
  gpuTimes: GpuTimes | undefined;

  /**
   * `timing` times every pass (the device must have been opened with
   * timestamps). `caches: false` keeps nothing between frames (brush
   * expansions, coverage geometry, picture rasters): cache-equivalence checks
   * compare its frames with a caching renderer's. `peaks` (testing mode)
   * measures each brushed mark's peak alpha in every frame `render` draws, for
   * the faint-mark check; its color output is the same. `brushLimit` (tests)
   * forces the brush pass's buffer limit below the device's, in bytes, so its
   * inputs and batches split; the pixels are the same. `fullBlur` (tests)
   * draws every glow, shadow and blur at full resolution (fx.ts `blurFx`).
   * `shaders` (the browser): `drop` draws a group without a shader that fails
   * to compile instead of throwing, `off` turns every shader effect off, and
   * `ran` hears each one drawn. `meshes: false` (tests of the tile path) draws
   * every picture through kept tiles, never from meshes (meshes.ts).
   * `rasterTile` sets the side of a kept picture tile in device px (default
   * 2048, rasters.ts), and `turns: false` draws every picture placement at
   * its exact transform, never through a canonical layer (turns.ts): the
   * stills build, which draws each chunk once with the still's body inline,
   * uses tiles near its chunk's size so a frame draws and holds less, and
   * draws nested pictures as they would draw inside the still's picture.
   */
  constructor(gpu: GpuHandle, options?: { timing?: boolean; caches?: boolean; peaks?: boolean; brushLimit?: number | undefined; fullBlur?: boolean; shaders?: { drop?: boolean; off?: () => boolean; ran?: () => void }; meshes?: boolean; rasterTile?: number; turns?: boolean }) {
    const caches = options?.caches ?? true;
    this.#fullBlur = options?.fullBlur ?? false;
    this.#measurePeaks = options?.peaks ?? false;
    this.#expander = new BrushExpander({ enabled: caches });
    this.#kept = new KeptValues(caches);
    this.#rasters = new RasterCache(gpu.device, { enabled: caches, tile: options?.rasterTile, turns: options?.turns });
    this.#timer = options?.timing === true && gpu.timestamps ? new PassTimer(gpu.device) : undefined;
    this.#gpu = gpu;
    this.#pool = new TexturePool(gpu.device);
    this.#arena = new BufferArena(gpu.device);
    this.#groups = new BindGroups(gpu.device, caches);
    this.#pipes = makePipelines(gpu.device);
    this.#atlas = new CoverageAtlas(gpu.device, gpu.atlasFormat);
    this.#marks = new MarkAtlas(gpu.device, { brushLimit: options?.brushLimit });
    this.#smear = new SmearPass(gpu.device, this.#marks.brushes);
    this.#painterly = new PainterlyPasses(gpu.device);
    this.#light = new LightPass(gpu.device);
    const sh = options?.shaders;
    this.#shaders = new ShaderPasses(gpu.device, { f0: this.#pipes.f0, f1: this.#pipes.f1, testing: this.#measurePeaks, drop: sh?.drop ?? false, ...(sh?.off === undefined ? {} : { off: sh.off }), ...(sh?.ran === undefined ? {} : { ran: sh.ran }) });
    this.#glyphs = new GlyphCache(gpu.raster);
    this.glyphMissing = new GlyphWatch(gpu.raster).missing;
    this.#images = new ImageCache(gpu.device);
    this.#mesh = new Meshes(gpu.device, { on: options?.meshes ?? true, caches });
  }

  /** What the renderer holds between frames: textures and their size, kept rasters and meshes, and the buffer arena's pages on the GPU (`arenaBytes`) and their CPU copies (`arenaCpu`). */
  get held(): { textures: number; bytes: number; inUse: number; images: number; imageBytes: number; strokes: number; geometry: number; tiles: number; tileBytes: number; arenaBytes: number; arenaCpu: number } & Meshes["held"] {
    const r = this.#rasters.held;
    const arena = this.#arena.bytes;
    return { textures: this.#pool.count, bytes: this.#pool.bytes, inUse: this.#pool.inUse, images: this.#images.count, imageBytes: this.#images.bytes, strokes: this.#expander.size, geometry: this.#kept.size, tiles: r.tiles, tileBytes: r.bytes, arenaBytes: arena.gpu, arenaCpu: arena.cpu, ...this.#mesh.held };
  }

  /** Lower, encode and submit one frame; the canvas is copied into `target` when given, and into `read` when `read` is asked for (by default, without a target). Throws before submitting on a bad scene. */
  #encode(scene: Scene, a: { ratio: number; temp: GPUBuffer[]; tiles: NewTile[]; target?: GPUTexture; read?: boolean; complete?: boolean; submitted?: (frame: SubmittedFrame) => void }): Encoded {
    const device = this.#gpu.device;
    const t0 = performance.now();
    this.#timer?.begin();
    this.#expander.beginFrame();
    this.#kept.beginFrame();
    this.#rasters.beginFrame(this.#pool.view);
    this.#arena.beginFrame();
    this.#groups.beginFrame();
    const work = new WorkTally();
    const lowering = new Lowering({ defer: a.target !== undefined && a.complete !== true, meshes: this.#mesh.beginFrame(this.#gpu.colors, this.#glyphs, { rasters: this.#rasters, images: this.#images, view: this.#pool.view }), colors: this.#gpu.colors, width: scene.width, height: scene.height, ratio: a.ratio, expander: this.#expander, glyphs: this.#glyphs, kept: this.#kept, rasters: this.#rasters, brushLimit: this.#marks.brushes.limit, work, shaderOk: (source) => this.#shaders.usable(source) });
    const root = lowering.lower(scene);
    const jobs = postOrder(root, []);
    chargeDrawn(jobs, work);
    const { pieces, marks, cells, clips } = packablesOf(jobs);
    const enc = device.createCommandEncoder();
    // Glyph cells the frame draws: its items' and its mesh batches' (meshes.ts), packed together.
    const allCells = [...new Set([...cells, ...this.#mesh.cells])];
    const stats = { ...emptyStats(), strokes: this.#expander.stats.strokes, expanded: this.#expander.stats.expanded, cacheHits: this.#expander.stats.hits, glyphs: allCells.length };
    const t1 = performance.now();
    const [timer, arena, groups] = [this.#timer, this.#arena, this.#groups];
    const atlas = this.#atlas.build(pieces, { enc, pool: this.#pool, arena, groups, minWidth: widthOf(root.rect), timer });
    stats.brushScratch = this.#marks.reserve(marks, { smears: jobs.flatMap((j) => drawnItems(j).flatMap((it) => (it.k === "smear" ? [it.smear.prepared] : []))), temp: a.temp });
    const markPages = this.#marks.build(marks, { enc, pool: this.#pool, temp: a.temp, arena, groups, timer, stats });
    const glyphPages = this.#glyphs.build(allCells, { device, pool: this.#pool });
    stats.pieces = pieces.length;
    stats.atlasPages = atlas.length;
    stats.markPages = markPages.length;
    const plan = this.#measurePeaks ? planPeaks(jobs, { tilesOnly: a.read === false }) : undefined;
    const peaks = plan === undefined || plan.slots.size === 0 ? undefined : bindPeaks(plan, { device, pipes: this.#pipes.peak(), temp: a.temp });
    const flags = this.#shaders.flagsFor(jobs, { temp: a.temp });
    const f: Frame = { device, enc, pool: this.#pool, pipes: this.#pipes, atlas, markPages, glyphPages, image: (v) => this.#images.get(v), smear: this.#smear, painterly: this.#painterly, light: this.#light, shaders: this.#shaders, shaderFlags: flags?.frame, temp: a.temp, arena, groups, stats, timer, peaks: peaks?.binding, work, fullBlur: this.#fullBlur, mesh: (j, into) => this.#mesh.inline(j, { f, ...into }) };
    buildClipPages(clips, f);
    work.clipPages = new Set(clips.map((c) => c.page)).size;
    const t2 = performance.now();
    for (const j of jobs) {
      encodeJob(j, f);
      if (j.keep !== undefined && j.tex !== undefined) {
        // A drawn picture tile moves into a texture of its own, kept between frames.
        const tex = this.#rasters.texture(j.rect);
        enc.copyTextureToTexture({ texture: j.tex }, { texture: tex }, [widthOf(j.rect), heightOf(j.rect)]);
        f.pool.release(j.tex);
        j.tex = tex;
        a.tiles.push({ version: j.keep.version, key: j.keep.key, rect: j.rect, tex });
        const picture = `picture ${JSON.stringify(j.keep.version.key)}`;
        work.charge("tileArea", widthOf(j.rect) * heightOf(j.rect), { key: picture, label: picture, picture: j.keep.version.key });
      }
    }
    const t3 = performance.now();
    stats.tileHits = this.#rasters.hits;
    stats.tilesDrawn = a.tiles.length;
    [stats.keptHits, stats.keptMisses] = [this.#kept.hits, this.#kept.misses];
    stats.cpu = { lower: t1 - t0, atlas: t2 - t1, encode: t3 - t2, submit: 0, brush: lowering.brushMs + stats.cpu.brush };
    stats.pictures = lowering.pictureTiles;
    stats.turns = { ...lowering.turns };
    stats.meshes = this.#mesh.stats;
    stats.work = work.work;
    const times = timer?.resolve(enc, a.temp);
    const peakRead = plan === undefined ? undefined : { read: peaks === undefined ? undefined : copyPeaks(peaks.buffer, { enc, device, temp: a.temp }), plan };
    const limits = flags === undefined ? undefined : { read: copyPeaks(flags.buffer, { enc, device, temp: a.temp }), where: flags.where };
    const submit = (): void => {
      this.#arena.flush();
      device.queue.submit([enc.finish()]);
      // In the task that took the canvas texture: a host's DOM write here reaches the screen with this frame.
      if (a.target !== undefined) a.submitted?.({ scene, width: a.target.width, height: a.target.height, ratio: a.ratio });
      stats.cpu.submit = performance.now() - t3;
    };
    const out = root.tex;
    if (out === undefined) throw new GpuRenderError({ detail: "the canvas job produced no layer" });
    const [width, height] = [widthOf(root.rect), heightOf(root.rect)];
    const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
    if (a.target !== undefined) {
      // A WebGPU canvas must be configured with format rgba8unorm and COPY_DST usage to receive the frame.
      if (a.target.format !== "rgba8unorm" || (a.target.usage & GPUTextureUsage.COPY_DST) === 0) throw new GpuRenderError({ detail: `present needs a canvas configured with format "rgba8unorm" and COPY_DST usage; got ${a.target.format}` });
      enc.copyTextureToTexture({ texture: out }, { texture: a.target }, [Math.min(width, a.target.width), Math.min(height, a.target.height)]);
    }
    if (a.read === false || (a.target !== undefined && a.read !== true)) {
      submit();
      return { read: undefined, width, height, bytesPerRow, stats, times, peaks: peakRead, limits };
    }
    const read = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    a.temp.push(read);
    enc.copyTextureToBuffer({ texture: out }, { buffer: read, bytesPerRow }, [width, height]);
    submit();
    return { read, width, height, bytesPerRow, stats, times, peaks: peakRead, limits };
  }

  /**
   * Render `scene` at `ratio` device pixels per logical pixel and read the
   * canvas back. Whether the frame succeeds or throws (a bad color, a GPU
   * error), its error scopes are popped and its buffers and textures freed.
   */
  async render(scene: Scene, ratio: number): Promise<Pixels> {
    await this.#shaders.prepare(sceneShaders(scene), { by: "frame" });
    return this.#frame(scene, { ratio }, async (out) => {
      const pixels = await readPixels(out);
      if (out.peaks !== undefined) this.peaks = await this.#peaksOf(out.peaks);
      this.shaderLimits = await limitsOf(out);
      return pixels;
    });
  }

  /**
   * Compile the shader effects `scene` uses that are not compiled yet, before its frame: a browser surface awaits
   * this before it takes the canvas texture. Starts a new frame for the shader cache. Returns warnings (shader text
   * that keeps changing). Throws `ShaderCompileError` unless the renderer drops failed shaders.
   */
  prepare(scene: Scene): Promise<string[]> {
    return this.#shaders.prepare(sceneShaders(scene), { by: "prepare" });
  }

  /**
   * Render `scene` and read nothing back (`--timing`'s frames between
   * captures): its counts, work and pass times are kept as `render`'s are. In
   * testing mode, a picture tile drawn this frame still keeps its marks'
   * strengths, which a later capture that reuses the tile reads.
   */
  async measure(scene: Scene, ratio: number): Promise<void> {
    await this.#shaders.prepare(sceneShaders(scene), { by: "frame" });
    await this.#frame(scene, { ratio, read: false }, async (out) => {
      // A picture tile first drawn here is reused later without running its shader again: report its flags now.
      this.shaderLimits = await limitsOf(out);
      if (out.peaks !== undefined && out.peaks.plan.tiles.some((t) => t.job.keep !== undefined)) await this.#peaksOf(out.peaks);
    });
  }

  /** Testing mode: the frame's marks' strengths; each tile drawn this frame keeps its own beside its raster. */
  async #peaksOf(p: { read: GPUBuffer | undefined; plan: PeakPlan }): Promise<MarkPeak[]> {
    const raw = p.read === undefined ? [] : await readPeaks(p.read);
    for (const t of p.plan.tiles) if (t.job.keep !== undefined) this.#rasters.notePeaks(t.job.keep.version, { key: t.job.keep.key, peaks: peaksOf(t.parts, raw) });
    return peaksOf(p.plan.frame, raw);
  }

  /**
   * Render `scene` into `target` (an rgba8unorm texture, such as a WebGPU
   * canvas's). With `read`, the same frame is also read back (the bytes the
   * target received), else nothing is. New picture tiles past the frame's
   * budget wait for a later present (`stats.turns.tilesRefused`) unless
   * `complete`; `render` and `measure` always draw every tile.
   */
  async present(scene: Scene, a: { ratio: number; target: GPUTexture; read?: boolean; complete?: boolean; submitted?: (frame: SubmittedFrame) => void }): Promise<Pixels | undefined> {
    return this.#frame(scene, a, async (out) => (out.read === undefined ? undefined : readPixels(out)));
  }

  /**
   * Free every texture and forget every kept value (brush expansions, coverage
   * geometry, picture rasters, glyphs, images, pooled textures and atlas
   * pages): a figure going to sleep (draft section 8). Pipelines and the
   * device stay; the next frame is drawn cold, with the same pixels. With
   * `keepCpu`, brush expansions, coverage geometry and glyph bitmaps (CPU
   * memory) are kept, and only GPU textures are freed; uploaded mesh chunks,
   * whose arrays went with the upload, are compiled again.
   */
  release(options?: { keepCpu?: boolean }): void {
    this.#pool.destroy();
    this.#arena.destroy();
    this.#groups.clear();
    this.#images.destroy();
    this.#rasters.destroy();
    this.#mesh.release(options);
    if (options?.keepCpu === true) return;
    this.#expander.clear();
    this.#kept.clear();
    this.#glyphs.clear();
  }

  async #frame<T>(...[scene, a, finish]: [Scene, { ratio: number; target?: GPUTexture; read?: boolean; complete?: boolean; submitted?: (frame: SubmittedFrame) => void }, (out: Encoded) => Promise<T>]): Promise<T> {
    const device = this.#gpu.device;
    const most = device.limits.maxTextureDimension2D;
    const [w, h] = [Math.ceil(scene.width * a.ratio), Math.ceil(scene.height * a.ratio)];
    if (w > most || h > most) throw new GpuRenderError({ detail: `the canvas ${scene.width}×${scene.height} at pixel ratio ${a.ratio} is ${w}×${h} device px, larger than this GPU's largest texture (${most} px a side)` });
    this.#pool.view = { w, h };
    const [temp, tiles]: [GPUBuffer[], NewTile[]] = [[], []];
    let kept = false;
    const scopes = new ErrorScopes(device);
    try {
      scopes.push(["validation", "out-of-memory"]);
      const out = this.#encode(scene, { ...a, temp, tiles });
      // Popped in the same synchronous step as the pushes and the encode, so no other figure on the device can take this frame's scopes.
      const errors = await scopes.popAll();
      if (errors.length > 0) {
        // A page that failed to allocate reports its size all the same: drop every page so the next frame makes its own.
        this.#arena.destroy();
        throw new GpuRenderError({ detail: errors.map((e) => e.message).join("; ") });
      }
      for (const t of tiles) this.#rasters.store(t.version, t);
      kept = true;
      const result = await finish(out);
      this.stats = out.stats;
      this.gpuTimes = out.times === undefined || this.#timer === undefined ? undefined : await this.#timer.read(out.times);
      return result;
    } catch (error) {
      // A readback the device abandons (lost, or out of memory) rejects with a bare AbortError: name what was drawn.
      if (error instanceof Error && error.name === "AbortError") throw new GpuRenderError({ detail: `the GPU stopped during a ${w}×${h} device px frame (its device was lost or ran out of memory), with ${Math.round(this.held.bytes / 1048576) + Math.round(this.held.tileBytes / 1048576)} MB of pooled textures and kept rasters held`, cause: error });
      throw error;
    } finally {
      // Encoding that threw leaves its scopes open: an allocation error they report (a page that failed to allocate) still poisons the arena.
      if ((await scopes.popAll()).length > 0) {
        this.#arena.destroy();
        kept = false;
      }
      for (const b of temp) b.destroy();
      if (!kept) for (const t of tiles) this.#rasters.discard(t.tex);
      this.#mesh.endFrame(kept);
      this.#rasters.endFrame();
      // Nothing in the pool outlives a frame: every texture goes back to it, and unused ones are freed.
      this.#pool.releaseAll();
      this.#pool.trim();
      this.#images.endFrame();
    }
  }

  /**
   * Verification and measurement: run the GPU sample pass over `strokes` on
   * its own and read the samples back (`SAMPLE_FLOATS` floats each, the
   * eighth a u32), with each stroke's contour ranges, the CPU time to pack,
   * upload and encode, and the pass's GPU time when timing.
   */
  async sampleBrushes(strokes: readonly Prepared[]): Promise<{ data: ArrayBuffer; count: number; ranges: BrushOutputs["ranges"]; batches: number; inputs: number; reads: number; encodeMs: number; gpuMs: number | undefined }> {
    const r = await readBrushPass(this.#gpu.device, { timer: this.#timer, bytes: SAMPLE_FLOATS * 4, limit: this.#marks.brushes.limit, encode: (f) => this.#marks.brushes.encode(strokes, f) });
    return { data: r.data, count: r.out.count, ranges: r.out.ranges, batches: r.out.batches, inputs: r.out.inputs, reads: r.reads, encodeMs: r.encodeMs, gpuMs: r.gpuMs };
  }

  /** Verification: the `dabs` and `capsules` entries' instances for `jobs` (`DAB_FLOATS` floats each, one per sample), as the mark atlas draws them, each stroke's range, and the batches and input buffers they took. */
  async brushInstances(jobs: readonly BrushJob[]): Promise<{ data: ArrayBuffer; count: number; strokes: InstanceOutputs["strokes"]; batches: number; inputs: number; reads: number }> {
    const r = await readBrushPass(this.#gpu.device, { timer: this.#timer, bytes: DAB_FLOATS * 4, limit: this.#marks.brushes.limit, encode: (f) => this.#marks.brushes.encodeMarks(jobs, f) });
    return { data: r.data, count: r.out.count, strokes: r.out.strokes, batches: r.out.batches, inputs: r.out.inputs, reads: r.reads };
  }

  /** Verification: the `smears` entry's dabs for one smudge or wet stroke `job` (`DAB_FLOATS` floats each, one per sample, shader-smear.ts's layout), as the smear pass reads them, and the batches it took. */
  async smearDabs(job: BrushJob): Promise<{ data: ArrayBuffer; count: number; batches: number }> {
    const r = await readBrushPass(this.#gpu.device, { timer: this.#timer, bytes: DAB_FLOATS * 4, limit: this.#marks.brushes.limit, encode: (f) => this.#marks.brushes.encodeSmear(job, f) });
    return { data: r.data, count: r.out.count, batches: r.out.batches };
  }

  /** Verification: the `bristles` entry's run vertices for bristle `jobs` (`RUN_FLOATS` floats each), as the mark atlas draws them, each stroke's range, and the batches (each one's range) and input buffers they took. */
  async bristleStrips(jobs: readonly BrushJob[]): Promise<{ data: ArrayBuffer; count: number; strokes: StripOutputs["strokes"]; batches: number; plan: StripOutputs["plan"]; inputs: number; reads: number }> {
    const r = await readBrushPass(this.#gpu.device, { timer: this.#timer, bytes: RUN_FLOATS * 4, limit: this.#marks.brushes.limit, encode: (f) => this.#marks.brushes.encodeBristles(jobs, f) });
    return { data: r.data, count: r.out.count, strokes: r.out.strokes, batches: r.out.batches, plan: r.out.plan, inputs: r.out.inputs, reads: r.reads };
  }

  /** Verification: draw capsule instances (the `capsules` entry's layout, slots on one page of `size`) in their order with the mark atlas's capsule pipeline, and read the page's alpha back, row by row. */
  capsulePage(capsules: Float32Array<ArrayBuffer>, size: { width: number; height: number }): Promise<Uint8Array> {
    return this.#marks.capsulePage(capsules, size);
  }

  /** Free every texture the renderer made. The device stays open. */
  destroy(): void {
    this.release({ keepCpu: true });
    this.#pipes.dummy.destroy();
    this.#timer?.destroy();
  }
}
