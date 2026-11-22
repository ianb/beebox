// A frame's readback: what `#encode` submitted, and its pixels mapped and
// copied out row by row.
import type { FrameStats } from "./frame.js";
import type { PeakPlan } from "./peaks.js";
import { GpuRenderError } from "../scene/errors.js";

/** Pixels read back: premultiplied RGBA bytes, row by row. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** A submitted frame: its readback buffer (none when drawn into a target), size, and counts. */
export interface Encoded {
  readonly read: GPUBuffer | undefined;
  readonly width: number;
  readonly height: number;
  readonly bytesPerRow: number;
  readonly stats: FrameStats;
  /** The pass timestamps to read once the frame is done, when timing. */
  readonly times: GPUBuffer | undefined;
  /** Testing mode: the marks' peak slots to read once the frame is done, when measuring them. */
  readonly peaks: { readonly read: GPUBuffer | undefined; readonly plan: PeakPlan } | undefined;
  /** Testing mode: the shader stages' flags to read, and each slot's group or shape. */
  readonly limits: { readonly read: GPUBuffer; readonly where: readonly string[] } | undefined;
}

/** Map a frame's readback buffer and copy out its rows. */
export async function readPixels(out: Encoded): Promise<Pixels> {
  const { read, width, height, bytesPerRow } = out;
  if (read === undefined) throw new GpuRenderError({ detail: "no readback buffer" });
  await read.mapAsync(GPUMapMode.READ);
  const src = new Uint8Array(read.getMappedRange());
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) data.set(src.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4);
  read.unmap();
  return { width, height, data };
}
