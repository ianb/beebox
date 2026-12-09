// What encoding one frame shares: the command encoder, the texture pool, the
// pipelines, the atlas pages (coverage, marks, glyphs), images, the smear
// pass, buffers to free after submit, and counts.
import type { BufferArena } from "./arena.js";
import type { BindGroups } from "./bind-groups.js";
import type { PixelsVersion, Scene } from "../scene/nodes.js";
import type { AtlasPage } from "./atlas.js";
import type { LightPass } from "./light.js";
import type { PainterlyPasses } from "./painterly.js";
import type { PeakBinding } from "./peaks.js";
import type { Job, R } from "./jobs.js";
import type { ShaderPasses } from "./shader-user.js";
import type { Pipelines } from "./pipelines.js";
import type { TexturePool } from "./pool.js";
import type { SmearPass } from "./smear.js";
import type { PassKind, PassTimer } from "./timing.js";
import type { Work, WorkTally } from "./work.js";
import { emptyWork } from "./work.js";

export interface FrameStats {
  jobs: number;
  pieces: number;
  atlasPages: number;
  passes: number;
  effectPasses: number;
  copies: number;
  draws: number;
  /** Brushed strokes asked for, expanded afresh, and taken from the expansion cache. */
  strokes: number;
  expanded: number;
  cacheHits: number;
  markPages: number;
  /** Brush pass batches (brush-pass.ts): 0 with no stamp or ink marks, 1 while a frame's brushes fit one batch. */
  brushBatches: number;
  /** Bytes of the frame's one brush sample buffer and output buffer (brush-pass.ts `reserve`), shared by every brush batch and smear. */
  brushScratch: number;
  smears: number;
  glyphs: number;
  /** Kept coverage geometry and linear marks: reused, and made this frame. */
  keptHits: number;
  keptMisses: number;
  /** Picture tiles reused, and drawn this frame. */
  tileHits: number;
  tilesDrawn: number;
  /**
   * CPU milliseconds: lowering the scene, building atlases, encoding jobs,
   * submitting. `brush` is the part of `lower` and `atlas` spent on brushed
   * strokes: preparation and placement at lowering, and the brush pass's
   * packing, upload and encoding in the mark atlas (its draws excluded). A
   * smudge's or wet stroke's brush pass is encoded with its layer and counts
   * in `encode`.
   */
  cpu: { lower: number; atlas: number; encode: number; submit: number; brush: number };
  /** Per picture key: tiles lowered afresh (a new version, or a new scale) and their CPU milliseconds, part of `cpu.lower`. */
  pictures: { key: string; tiles: number; ms: number }[];
  /** Work counters (work.ts), by drawing: what the cost warning judges. */
  work: Work;
  /** Glow, shadow and blur stages drawn at reduced resolution, by the larger axis factor (fx.ts). */
  downBlurs: { f2: number; f4: number };
  /** Turned pictures' canonical layers (turns.ts): drawn afresh, reused, target pixels composited through them, and placements refused one. */
  turns: { drawn: number; reused: number; pixels: number; refused: number; fixed: number; tilesRefused: number };
  /** The mesh path (meshes.ts): placements drawn from meshes, chunks compiled and bytes uploaded this frame. */
  meshes: { placements: number; still: number; compiled: number; uploaded: number };
}

export interface Frame {
  readonly device: GPUDevice;
  readonly enc: GPUCommandEncoder;
  readonly pool: TexturePool;
  readonly pipes: Pipelines;
  readonly atlas: readonly AtlasPage[];
  readonly markPages: readonly AtlasPage[];
  readonly glyphPages: readonly AtlasPage[];
  readonly image: (version: PixelsVersion) => GPUTexture;
  readonly smear: SmearPass;
  readonly painterly: PainterlyPasses;
  readonly light: LightPass;
  readonly shaders: ShaderPasses;
  /** Testing mode: each shader stage's flag slot and the slots' bind group; undefined when not measuring, or with no shader. */
  readonly shaderFlags: { readonly slots: ReadonlyMap<Job, number>; readonly group: GPUBindGroup } | undefined;
  /** Buffers made for this frame, destroyed once it is submitted. */
  readonly temp: GPUBuffer[];
  /** The frame's small buffers, as slices of kept pages (arena.ts). */
  readonly arena: BufferArena;
  readonly stats: FrameStats;
  /** Bind groups kept between frames, by what they bind (bind-groups.ts). */
  readonly groups: BindGroups;
  /** Timestamp queries per pass, when the renderer times passes. */
  readonly timer: PassTimer | undefined;
  /** Testing mode: draws of marks keep their peak alpha (peaks.ts); undefined when not measuring, or with no marks. */
  readonly peaks: PeakBinding | undefined;
  /** The frame's work counters, charged by the passes that do the work. */
  readonly work: WorkTally;
  /** Tests: every glow, shadow and blur at full resolution (fx.ts), to compare the reduced-resolution path with. */
  readonly fullBlur: boolean;
  /** Draws a mesh batch over a layer, in its place among the layer's items (meshes.ts). */
  readonly mesh: (job: Job, into: { tex: GPUTexture; rect: R }) => void;
}

export function emptyStats(): FrameStats {
  return { jobs: 0, pieces: 0, atlasPages: 0, passes: 0, effectPasses: 0, copies: 0, draws: 0, strokes: 0, expanded: 0, cacheHits: 0, markPages: 0, brushBatches: 0, brushScratch: 0, smears: 0, glyphs: 0, keptHits: 0, keptMisses: 0, tileHits: 0, tilesDrawn: 0, cpu: { lower: 0, atlas: 0, encode: 0, submit: 0, brush: 0 }, pictures: [], work: emptyWork(), downBlurs: { f2: 0, f4: 0 }, turns: { drawn: 0, reused: 0, pixels: 0, refused: 0, fixed: 0, tilesRefused: 0 }, meshes: { placements: 0, still: 0, compiled: 0, uploaded: 0 } };
}

/** A read-only storage binding holding `data`: a slice of the frame's arena (arena.ts). */
export function storage(f: Frame, data: ArrayBuffer): GPUBufferBinding {
  return f.arena.write(data);
}

/** Timestamp writes for a pass of `kind`, as a pass descriptor's spread; empty when not timing. */
export function timed(f: { readonly timer: PassTimer | undefined }, kind: PassKind): { timestampWrites?: GPURenderPassTimestampWrites } {
  const w = f.timer?.writes(kind);
  return w === undefined ? {} : { timestampWrites: w };
}

/** Count an effect pass (`w`×`h` output pixels, `taps` texel reads each), charged to the drawing being encoded. */
export function effectPass(f: Frame, a: { w: number; h: number; taps: number }): void {
  f.stats.effectPasses++;
  f.work.pass(a);
}

/** Begin a pass of `kind` on `tex`, cleared or kept. */
export function beginPass(f: Frame, a: { tex: GPUTexture; clear: boolean; kind: PassKind }): GPURenderPassEncoder {
  f.stats.passes++;
  return f.enc.beginRenderPass({ colorAttachments: [{ view: a.tex.createView(), loadOp: a.clear ? "clear" : "load", clearValue: [0, 0, 0, 0], storeOp: "store" }], ...timed(f, a.kind) });
}

/**
 * A presented frame's work, just submitted to the GPU queue (`present`'s `submitted`): its scene, the canvas
 * texture's size in device pixels, and the device pixels per logical pixel it was drawn at.
 */
export interface SubmittedFrame {
  readonly scene: Scene;
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
}
