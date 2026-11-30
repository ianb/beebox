// A stills build (plan:canvas-loop-tiles, Track 2; tiles, plan:canvas-loop-tiles-phase2.subplan,
// Track 1): each declared still drawn by its own `draw` into a pyramid of
// opaque 512-texel WebP tiles. Each level is drawn from the still's drawing at
// its own scale, not scaled down from another level. The still is placed once
// per 1024-pixel chunk of a level, on one recorder and one renderer: every
// chunk is a window on the same recorded picture, so a mark or shadow that
// crosses a chunk edge is cut by the renderer's own culling. Each chunk is
// cut into its tiles as soon as it is read back, and the renderer's caches
// are released after it; no canvas of a level's full size exists. The still's
// one placement is drawn inline where that draws the same pixels (inlineStill),
// its body straight into the chunk, so its meshable pictures draw from meshes
// and only the rest are rastered; those are rastered in 512-texel tiles, not
// the live renderer's 2048, and at their exact transforms, as inside the
// still's picture. A chunk then draws and holds a fraction of the pixels: on
// a GPU-less server, where textures are host memory, a map's build went from
// killed past 2.5 GB to finishing at about 1.6 GB. A still
// with a texel less than opaque inside its declared rectangle is recorded as
// live only, and its tiles are removed. Each recording runs under the run's
// synchronous guards, with the sketch's images decoded once for the build.
// The build writes into `dir` and nothing else: publishing it is the caller's.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Canvas, ImageData } from "@napi-rs/canvas";
import type { StillsDecl } from "../../core/tea.js";
import type { GpuHandle } from "../../device/open.js";
import { CliError } from "../errors.js";
import { SceneRecorder } from "../../scene/recorder/view.js";
import { DEFAULT_STILL_SCALE, TILE, stillLevels, tileRect } from "../../scene/stills/decl.js";
import type { StillLevel } from "../../scene/stills/decl.js";
import type { LoadedTeaModule } from "../tea-load.js";
import type { PictureVersion, PlaceNode, Scene, SceneNode } from "../../scene/nodes.js";
import { IDENTITY } from "../../scene/mat.js";
import { GpuRenderer, readsSurroundings } from "../../gpu/renderer.js";
import { sharedGpu } from "../scene/surface.js";
import { decodeHeadless, withGuards } from "../tea-runtime/runner.js";
import { preloadImages } from "../../scene/images/preload.js";
import type { DecodedImages } from "../../scene/images/preload.js";
import { STILL_CHUNK, chunksOf, tilesIn } from "./chunks.js";
import type { StillChunk } from "./chunks.js";
import { STILL_MANIFEST, stillTileFile } from "../../scene/stills/manifest.js";
import type { BuiltStill, StillManifest } from "../../scene/stills/manifest.js";

/** WebP quality of a built tile. */
const QUALITY = 90;

/** The side of a kept picture raster while building, in device px: one tile, as a still's chunk is two. */
const BUILD_RASTER_TILE = 512;

/** A `background` in the still's own body (not inside a picture it places, which keeps its own): it fills and paints relative to the picture's rectangle. */
function ownBackground(nodes: readonly SceneNode[]): boolean {
  return nodes.some((n) => n.kind === "background" || ((n.kind === "at" || n.kind === "group" || n.kind === "clip") && ownBackground(n.children)) || (n.kind === "mask" && ownBackground([...n.mask, ...n.body])));
}

/**
 * A chunk's scene as the build records it (one `at` holding one placement of
 * the still) with that placement drawn inline: its children in its place.
 * That draws the same pixels when the placement is plain (at the origin,
 * opacity 1, normal blend, no erase, tint, multiply or material), on an empty
 * canvas, under the chunk's whole-texel translation, of a sized still whose
 * body has no `background` of its own (it paints relative to the picture's
 * rectangle) and reads no surroundings (lighting, smudge, wet, wash and
 * hatching read across the whole picture, past the chunk); the paper a
 * stroke or group bites into is recorded on that node. Pictures placed in the
 * body must also draw at their exact transforms, as inside the still's
 * picture: the build's renderer has `turns: false`. Any other scene is kept.
 */
export function inlineStill(scene: Scene): Scene {
  const [at, ...rest] = scene.children;
  if (at?.kind !== "at" || rest.length > 0 || at.matrix[1] !== 0 || at.matrix[2] !== 0 || !Number.isInteger(at.matrix[4]) || !Number.isInteger(at.matrix[5])) return scene;
  const [n, ...more] = at.children;
  if (n?.kind !== "place" || more.length > 0 || !inlinable(n)) return scene;
  return { ...scene, children: [{ ...at, children: [{ kind: "at", name: n.name, hitPad: n.hitPad, matrix: IDENTITY, children: n.picture.children }] }] };
}

/** A plain placement at the origin of a sized still picture with no background of its own that reads no surroundings. */
function inlinable(n: PlaceNode): n is PlaceNode & { picture: PictureVersion } {
  const p = n.picture;
  if (p.kind !== "picture") return false;
  const plain = n.x === 0 && n.y === 0 && n.opacity === 1 && n.blend === "normal" && !n.erase && n.tint === undefined && n.multiply === undefined && n.material === undefined;
  return plain && p.sized && p.x === 0 && p.y === 0 && p.key.startsWith("still:") && !ownBackground(p.children) && !readsSurroundings(p);
}

/** One tile cut from a chunk: straight RGBA, every texel opaque. */
export interface StillTile {
  readonly k: number;
  readonly col: number;
  readonly row: number;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** A still drawn level by level: its levels, and the first level with a texel less than opaque inside the declared rectangle. */
export interface RenderedStill {
  readonly scale: number;
  readonly levels: readonly StillLevel[];
  /** How many of the checked texels of level `k` are less than opaque; undefined when none are. */
  readonly transparent: { readonly k: number; readonly count: number; readonly of: number } | undefined;
  /** No texel of the finest level lies wholly inside the declared rectangle: nothing could be checked, and nothing was drawn. */
  readonly noInterior: boolean;
  /** The recorder's warnings, once each. */
  readonly warnings: readonly string[];
}

/**
 * Tile `at` of a chunk's pixels (premultiplied, as read back), as straight
 * opaque RGBA. Inside the declared rectangle every texel is opaque (else the
 * still is live only), so only a texel the rectangle's edge cuts is less than
 * opaque: its color is divided out and it is made opaque, as the layer clips
 * it to the rectangle.
 */
function cutTile(px: { data: Uint8Array; width: number }, a: { chunk: StillChunk; rect: { x: number; y: number; width: number; height: number } }): Uint8ClampedArray {
  const { rect, chunk } = a;
  const out = new Uint8ClampedArray(rect.width * rect.height * 4);
  for (let y = 0; y < rect.height; y++) {
    const from = ((rect.y - chunk.y + y) * px.width + (rect.x - chunk.x)) * 4;
    out.set(px.data.subarray(from, from + rect.width * 4), y * rect.width * 4);
  }
  for (let i = 3; i < out.length; i += 4) {
    const alpha = out[i] ?? 255;
    if (alpha === 255) continue;
    if (alpha > 0) for (let c = i - 3; c < i; c++) out[c] = Math.round(((out[c] ?? 0) * 255) / alpha);
    out[i] = 255;
  }
  return out;
}

/**
 * Draw still `name` of `stills` level by level, chunk by chunk (`chunk`
 * device pixels across, a whole number of tiles; default 1024), handing each
 * tile to `onTile` as its chunk is read. Stops after the first level with a
 * texel less than opaque inside the declared rectangle, and hands on no tile
 * after the first such chunk.
 */
export async function renderStill(a: { gpu: GpuHandle; stills: StillsDecl; name: string; chunk?: number; images?: DecodedImages; onTile: (tile: StillTile) => Promise<void> | void }): Promise<RenderedStill> {
  const decl = a.stills[a.name];
  if (decl === undefined) throw new CliError({ detail: `the sketch declares no still "${a.name}"` });
  const scale = decl.scale ?? DEFAULT_STILL_SCALE;
  const size = a.chunk ?? STILL_CHUNK;
  const levels = stillLevels({ ...decl, scale });
  const recorder = new SceneRecorder({ width: size + 1, height: size + 1 }, { stills: a.stills, colors: a.gpu.colors, ...(a.images === undefined ? {} : { images: a.images }) });
  const renderer = new GpuRenderer(a.gpu, { rasterTile: BUILD_RASTER_TILE, turns: false });
  const warnings = new Set<string>();
  // A still under one texel across has no texel the opacity check can trust: it stays live.
  if (Math.floor(decl.width * scale) === 0 || Math.floor(decl.height * scale) === 0) {
    renderer.destroy();
    return { scale, levels, transparent: undefined, noInterior: true, warnings: [] };
  }
  try {
    for (const level of levels) {
      // Only texels wholly inside the declared rectangle must be opaque; a fractional edge's last texel is cut by it.
      const inside = { width: Math.floor(decl.width * level.scale), height: Math.floor(decl.height * level.scale) };
      let count = 0;
      for (const c of chunksOf(level, size)) {
        const rec = withGuards(() => recorder.record((v) => v.at({ matrix: [level.scale, 0, 0, level.scale, -c.x, -c.y] }, v.place(v.still(a.name), 0, 0))));
        for (const w of rec.warnings) warnings.add(w);
        const px = await renderer.render({ ...inlineStill(rec.scene), width: c.width, height: c.height }, 1);
        renderer.release();
        // The chunk's own stride only: its overlap texel is the next chunk's, and is counted there.
        for (let y = 0; y < Math.min(c.height, size, inside.height - c.y); y++) {
          for (let x = 0, row = y * px.width * 4; x < Math.min(c.width, size, inside.width - c.x); x++) if ((px.data[row + x * 4 + 3] ?? 0) < 255) count++;
        }
        if (count > 0) continue;
        for (const at of tilesIn(level, { chunk: c, size })) {
          const rect = tileRect(level, at);
          await a.onTile({ k: level.k, ...at, width: rect.width, height: rect.height, data: cutTile(px, { chunk: c, rect }) });
        }
      }
      if (count > 0) return { scale, levels, transparent: { k: level.k, count, of: inside.width * inside.height }, noInterior: false, warnings: [...warnings] };
    }
  } finally {
    renderer.destroy();
  }
  return { scale, levels, transparent: undefined, noInterior: false, warnings: [...warnings] };
}

const plural = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? "" : "s"}`;
const percent = (part: number, whole: number): string => `${((100 * part) / whole).toFixed(1)}%`;

/** Why a drawn still stays live: its transparent texels, or no texel wholly inside its rectangle. */
function whyLive(drawn: RenderedStill, a: { scale: number }): string {
  if (drawn.transparent === undefined) return `no texel lies wholly inside its rectangle at scale ${String(a.scale)}; raise scale or widen the still to build an image`;
  const { k, count, of } = drawn.transparent;
  return `${percent(count, of)} of pixels are transparent (${String(count)} of ${String(of)}${k === 0 ? "" : `, at 1/${String(2 ** k)} size`}); paint every pixel (a background rect) to build an image`;
}

/** Encode one tile as an opaque WebP. */
async function encodeTile(tile: StillTile): Promise<Buffer> {
  const canvas = new Canvas(tile.width, tile.height);
  canvas.getContext("2d").putImageData(new ImageData(tile.data, tile.width, tile.height), 0, 0);
  return canvas.encode("webp", QUALITY);
}

/** Build one still: its tiles in `dir/<name>/`, or why it stays live (and no directory). */
async function buildOne(a: { gpu: GpuHandle; stills: StillsDecl; images: DecodedImages; name: string; dir: string; progress: (line: string) => void }): Promise<BuiltStill> {
  const t0 = performance.now();
  const stillDir = join(a.dir, a.name);
  let bytes = 0;
  let tiles = 0;
  const made = new Set<number>();
  const drawn = await renderStill({
    ...a,
    onTile: async (tile) => {
      if (!made.has(tile.k)) {
        await mkdir(join(stillDir, String(tile.k)), { recursive: true });
        made.add(tile.k);
      }
      const webp = await encodeTile(tile);
      await writeFile(join(stillDir, stillTileFile(tile)), webp);
      bytes += webp.byteLength;
      tiles++;
    },
  });
  for (const w of drawn.warnings) a.progress(`${a.name}: warning: ${w}`);
  const top = drawn.levels[0];
  if (top === undefined) throw new CliError({ detail: `still "${a.name}" has no levels` });
  const texels = `${String(top.width)}×${String(top.height)} texels`;
  if (drawn.transparent !== undefined || drawn.noInterior) {
    // A live-only still publishes nothing: its tiles written so far go.
    await rm(stillDir, { recursive: true, force: true });
    const why = whyLive(drawn, { scale: drawn.scale });
    a.progress(`${a.name}: live only, ${texels}, ${String(Math.round(performance.now() - t0))} ms: ${why}`);
    return { built: false, why };
  }
  a.progress(`${a.name}: ${texels} in ${plural(drawn.levels.length, "level")}, ${plural(tiles, "tile")}, ${String(bytes)} bytes, ${String(Math.round(performance.now() - t0))} ms`);
  return { built: true, width: top.width, height: top.height, scale: drawn.scale, tile: TILE, levels: drawn.levels.length, dir: a.name };
}

/**
 * Build every still `module` declares into `dir` (created if missing): one
 * `<still>/` directory of tiles per opaque still and `manifest.json`. There
 * is no partial build: every declared still is in the manifest. `progress`
 * gets one line per still.
 */
export async function buildStills(a: { module: LoadedTeaModule; dir: string; progress?: (line: string) => void }): Promise<StillManifest> {
  const gpu = await sharedGpu();
  if (gpu === undefined) throw new CliError({ detail: "no GPU adapter: Dawn (WebGPU for Node) found none, so the stills build cannot draw" });
  const stills = a.module.stills ?? {};
  const progress = a.progress ?? ((): void => undefined);
  await mkdir(a.dir, { recursive: true });
  // The sketch's images, decoded once for every still, as a run decodes them before init.
  const images = (await preloadImages(a.module.images, { decode: decodeHeadless })) ?? new Map();
  const manifest: StillManifest = { format: 2, stills: {} };
  for (const name of Object.keys(stills)) manifest.stills[name] = await buildOne({ gpu, stills, images, name, dir: a.dir, progress });
  await writeFile(join(a.dir, STILL_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}
