import { SketchUsageError } from "./errors.js";
import type { Vec2 } from "./tea.js";

export interface PixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
export type PixelPen = ReturnType<typeof pixelPen>;
const { round, min, max, sqrt } = Math;

function checkBuffer({ width, height, data }: PixelBuffer) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 0 || height < 0 || data.length !== width * height * 4)
    throw new SketchUsageError({ detail: "Use integer pixel dimensions and exactly four RGBA bytes per pixel" });
}

// All marks resolve to opaque integer runs. Round a moving joint once,
// then build its attached details relative to the same pixel.
export function pixelPen({ width, height, data }: PixelBuffer, wrap?: boolean) {
  checkBuffer({ width, height, data });
  function rect(...[x, y, w, h, color]: [x: number, y: number, width: number, height: number, color: number]) {
    if (!Number.isInteger(color) || color < 0 || color > 0xffffff)
      throw new SketchUsageError({ detail: "Use a packed RGB integer from 0 to 0xffffff" });
    // Draw across both edges of a looping scenery strip. Never wrap the actor.
    if (wrap && width > 0) {
      w = min(w, width);
      x = ((x % width) + width) % width;
      if (x + w > width) {
        const spill = x + w - width;
        rect(0, y, spill, h, color);
        w -= spill;
      }
    }
    const l = max(0, round(x)),
      r = min(width, round(x + w));
    const top = max(0, round(y)),
      end = min(height, round(y + h));
    const red = color >> 16,
      green = (color >> 8) & 255,
      blue = color & 255;
    for (let j = top; j < end; j++) {
      let n = 4 * (j * width + l);
      for (let i = l; i < r; i++) {
        data[n++] = red;
        data[n++] = green;
        data[n++] = blue;
        data[n++] = 255;
      }
    }
  }
  function dot(...[x, y, c]: [x: number, y: number, color: number]) {
    rect(x, y, 1, 1, c);
  }
  function oval(...[x, y, w, h, c]: [centerX: number, centerY: number, radiusX: number, radiusY: number, color: number]) {
    for (let j = -Math.floor(h); j <= h; j++) {
      const half = round(w * sqrt(1 - (j * j) / (h + 0.25) ** 2));
      rect(x - half, y + j, 2 * half + 1, 1, c);
    }
  }
  function line(...[x, y, u, v, c, wide = 1]: [x: number, y: number, endX: number, endY: number, color: number, width?: number]) {
    const length = max(1, Math.ceil(max(Math.abs(x - u), Math.abs(y - v))));
    for (let i = 0; i <= length; i++) {
      const t = i / length;
      rect(x + (u - x) * t - (wide >> 1), y + (v - y) * t - (wide >> 1), wide, wide, c);
    }
  }
  function poly(vertices: readonly Vec2[], c: number) {
    const ys = vertices.map((v) => v[1]);
    const bottom = min(height, round(max(...ys)));
    for (let y = max(0, round(min(...ys))); y < bottom; y++) {
      // Sample both axes at pixel centers. At a half-pixel tie, match rect.
      const center = y + 0.5;
      const xs: number[] = [];
      let prev = vertices[vertices.length - 1];
      for (const v of vertices) {
        if (prev && prev[1] >= center !== v[1] >= center) {
          xs.push(v[0] + ((center - v[1]) * (prev[0] - v[0])) / (prev[1] - v[1]));
        }
        prev = v;
      }
      xs.sort((a, b) => a - b);
      for (let k = 1; k < xs.length; k += 2) {
        const x = xs[k - 1] ?? 0;
        rect(x, y, (xs[k] ?? x) - x, 1, c);
      }
    }
  }
  function stamp(
    rows: readonly string[],
    options: {
      at: Vec2;
      anchor?: Vec2;
      flip?: boolean;
      palette: Readonly<Record<string, number>>;
      scale?: number;
    },
  ) {
    const [ax, ay] = options.anchor ?? [0, 0];
    const [x, y] = options.at.map(round);
    const n = max(1, round(options.scale ?? 1));
    const dx = options.flip ? -n : n;
    for (const [j, row] of rows.entries()) {
      for (const [i, key] of Array.from(row).entries()) {
        const c = options.palette[key];
        if (key !== "." && c !== undefined) rect((x ?? 0) + dx * (i - ax), (y ?? 0) + n * (j - ay), n, n, c);
      }
    }
  }
  return { dot, rect, oval, line, poly, stamp };
}

/** Opaque pixel runs as SVG path strings, one path per ink. */
export function pixelPaths(size: PixelBuffer) {
  checkBuffer(size);
  const { data } = size;
  const runs = new Map<number, string>();
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; ) {
      const i = 4 * (y * size.width + x);
      if (!data[i + 3]) {
        x++;
        continue;
      }
      const c = ((data[i] ?? 0) << 16) + ((data[i + 1] ?? 0) << 8) + (data[i + 2] ?? 0);
      let end = x + 1;
      for (; end < size.width; end++) {
        const j = 4 * (y * size.width + end);
        if (!data[j + 3] || data[j] !== data[i] || data[j + 1] !== data[i + 1] || data[j + 2] !== data[i + 2])
          break;
      }
      runs.set(c, (runs.get(c) ?? "") + `M${x} ${y}H${end}v1H${x}Z`);
      x = end;
    }
  }
  return Array.from(runs, ([c, path]) => ({ path, fill: "#" + c.toString(16).padStart(6, "0") }));
}
