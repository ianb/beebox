// A stills build (plan:canvas-loop-tiles, Track 2): each declared still drawn
// by its own `draw` into one opaque WebP image. The still is placed once per
// 1024-pixel chunk of its image, at `scale` device pixels per unit, on one
// recorder and one renderer: every chunk is a window on the same recorded
// picture, so a mark or shadow that crosses a chunk edge is cut by the
// renderer's own culling. Each chunk is read back into one CPU canvas of the
// still's full size, and the renderer's caches are released after it. A still
// with any pixel less than opaque is recorded as live only. Each recording
// runs under the run's synchronous guards, with the sketch's images decoded
// once for the build. The build writes into `dir` and
// nothing else: publishing it is the caller's.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Canvas, ImageData } from "@napi-rs/canvas";
import type { StillsDecl } from "../../core/tea.js";
import type { GpuHandle } from "../../device/open.js";
import { GpuRenderer } from "../../gpu/renderer.js";
import { CliError } from "../errors.js";
import { SceneRecorder } from "../../scene/recorder/view.js";
import { DEFAULT_STILL_SCALE, stillTexels } from "../../scene/stills/decl.js";
import type { LoadedTeaModule } from "../tea-load.js";
import { sharedGpu } from "../scene/surface.js";
import { decodeHeadless, withGuards } from "../tea-runtime/runner.js";
import { preloadImages } from "../../scene/images/preload.js";
import type { DecodedImages } from "../../scene/images/preload.js";
import { STILL_CHUNK, chunksOf } from "./chunks.js";
import { STILL_MANIFEST, stillFile } from "../../scene/stills/manifest.js";
import type { BuiltStill, StillManifest } from "../../scene/stills/manifest.js";

/** WebP quality of a built image. */
const QUALITY = 90;

/** A still drawn into its full-size canvas, and how many of its pixels are less than opaque. */
export interface RenderedStill {
  readonly canvas: Canvas;
  readonly scale: number;
  readonly transparent: number;
  /** The recorder's warnings, once each. */
  readonly warnings: readonly string[];
}

/** Draw still `name` of `stills` into one canvas of its image size, chunk by chunk (`chunk` device pixels across; default 1024). */
export async function renderStill(a: { gpu: GpuHandle; stills: StillsDecl; name: string; chunk?: number; images?: DecodedImages }): Promise<RenderedStill> {
  const decl = a.stills[a.name];
  if (decl === undefined) throw new CliError({ detail: `the sketch declares no still "${a.name}"` });
  const scale = decl.scale ?? DEFAULT_STILL_SCALE;
  const size = a.chunk ?? STILL_CHUNK;
  const image = stillTexels({ ...decl, scale });
  const canvas = new Canvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  const recorder = new SceneRecorder({ width: size, height: size }, { stills: a.stills, colors: a.gpu.colors, ...(a.images === undefined ? {} : { images: a.images }) });
  const renderer = new GpuRenderer(a.gpu);
  const warnings = new Set<string>();
  let transparent = 0;
  try {
    for (const c of chunksOf({ ...decl, scale, size })) {
      const rec = withGuards(() => recorder.record((v) => v.at({ matrix: [scale, 0, 0, scale, -c.x, -c.y] }, v.place(v.still(a.name), 0, 0))));
      for (const w of rec.warnings) warnings.add(w);
      const px = await renderer.render({ ...rec.scene, width: c.width, height: c.height }, 1);
      renderer.release();
      for (let i = 3; i < px.data.length; i += 4) if ((px.data[i] ?? 0) < 255) transparent++;
      // Premultiplied as read back: the same bytes as straight alpha wherever the pixel is opaque, the only case kept.
      ctx.putImageData(new ImageData(new Uint8ClampedArray(px.data.buffer, px.data.byteOffset, px.data.byteLength), px.width, px.height), c.x, c.y);
    }
  } finally {
    renderer.destroy();
  }
  return { canvas, scale, transparent, warnings: [...warnings] };
}

const percent = (part: number, whole: number): string => `${((100 * part) / whole).toFixed(1)}%`;

/** Build one still: its image file in `dir`, or why it stays live. */
async function buildOne(a: { gpu: GpuHandle; stills: StillsDecl; images: DecodedImages; name: string; dir: string; progress: (line: string) => void }): Promise<BuiltStill> {
  const t0 = performance.now();
  const drawn = await renderStill(a);
  for (const w of drawn.warnings) a.progress(`${a.name}: warning: ${w}`);
  const { width, height } = drawn.canvas;
  const ms = Math.round(performance.now() - t0);
  if (drawn.transparent > 0) {
    const why = `${percent(drawn.transparent, width * height)} of pixels are transparent (${drawn.transparent} of ${width * height}); paint every pixel (a background rect) to build an image`;
    a.progress(`${a.name}: live only, ${width}×${height} texels, ${ms} ms: ${why}`);
    return { built: false, why };
  }
  const bytes = await drawn.canvas.encode("webp", QUALITY);
  const file = stillFile(a.name);
  await writeFile(join(a.dir, file), bytes);
  a.progress(`${a.name}: ${width}×${height} texels, ${bytes.byteLength} bytes, ${Math.round(performance.now() - t0)} ms`);
  return { built: true, width, height, scale: drawn.scale, file };
}

/**
 * Build every still `module` declares into `dir` (created if missing): one
 * `<still>.webp` per opaque still and `manifest.json`. There is no partial
 * build: every declared still is in the manifest. `progress` gets one line
 * per still.
 */
export async function buildStills(a: { module: LoadedTeaModule; dir: string; progress?: (line: string) => void }): Promise<StillManifest> {
  const gpu = await sharedGpu();
  if (gpu === undefined) throw new CliError({ detail: "no GPU adapter: Dawn (WebGPU for Node) found none, so the stills build cannot draw" });
  const stills = a.module.stills ?? {};
  const progress = a.progress ?? ((): void => undefined);
  await mkdir(a.dir, { recursive: true });
  // The sketch's images, decoded once for every still, as a run decodes them before init.
  const images = (await preloadImages(a.module.images, { decode: decodeHeadless })) ?? new Map();
  const manifest: StillManifest = { format: 1, stills: {} };
  for (const name of Object.keys(stills)) manifest.stills[name] = await buildOne({ gpu, stills, images, name, dir: a.dir, progress });
  await writeFile(join(a.dir, STILL_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}
