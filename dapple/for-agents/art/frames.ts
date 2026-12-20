// Lining up animation frames drawn separately (by hand, or redrawn by Codex):
// each comes back a little bigger or smaller and a little off to one side.
// Registration puts every frame on one canvas, scaled so the character has
// the same amount of ink as the first frame and standing on the same ground,
// with its mass centered. Pure functions over RGBA pixels (see cutout.ts).

import { contentBounds, type Pixels } from "./cutout.ts";

interface Anchor {
  /** Horizontal center of mass of the opaque pixels. */
  readonly cx: number;
  /** The lowest opaque row: where the feet touch the ground. */
  readonly ground: number;
  /** sqrt(opaque area): a size that doesn't change when a foot lifts. */
  readonly size: number;
}

function anchorOf(image: Pixels): Anchor {
  const { width, height, data } = image;
  let mass = 0;
  let sumX = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = (data[(y * width + x) * 4 + 3] ?? 0) / 255;
      mass += a;
      sumX += a * x;
    }
  }
  const box = contentBounds(image, { minAlpha: 128 });
  return {
    cx: mass === 0 ? width / 2 : sumX / mass,
    ground: box === null ? height : box.y + box.h,
    size: Math.sqrt(mass),
  };
}

/** Bilinear sample of premultiplied RGBA at (x, y); outside is transparent. */
function sample(image: Pixels, at: { x: number; y: number }): [number, number, number, number] {
  const { x, y } = at;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ] as const) {
    const px = x0 + dx;
    const py = y0 + dy;
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
    const w = (dx === 0 ? 1 - (x - x0) : x - x0) * (dy === 0 ? 1 - (y - y0) : y - y0);
    const i = (py * image.width + px) * 4;
    const a = (image.data[i + 3] ?? 0) / 255;
    out[0] += (image.data[i] ?? 0) * a * w;
    out[1] += (image.data[i + 1] ?? 0) * a * w;
    out[2] += (image.data[i + 2] ?? 0) * a * w;
    out[3] += a * w;
  }
  return out;
}

/**
 * Registers cut-out frames: all scaled to the first frame's size, feet on
 * one ground line, centers of mass on one vertical, on a shared canvas whose
 * first frame is `height` pixels tall (plus room for whatever sticks out).
 */
export function registerFrames(frames: readonly Pixels[], height: number): Pixels[] {
  const anchors = frames.map((f) => anchorOf(f));
  const first = anchors[0];
  const firstFrame = frames[0];
  if (first === undefined || firstFrame === undefined) return [];
  const base = height / firstFrame.height;
  // Each frame's scale to output pixels, and its extent around its anchor.
  const placed = frames.map((f, i) => {
    const anchor = anchors[i] ?? first;
    const scale = base * (anchor.size === 0 ? 1 : first.size / anchor.size);
    return {
      f,
      anchor,
      scale,
      left: anchor.cx * scale,
      right: (f.width - anchor.cx) * scale,
      up: anchor.ground * scale,
      down: (f.height - anchor.ground) * scale,
    };
  });
  const half = Math.ceil(Math.max(...placed.map((p) => Math.max(p.left, p.right))));
  const up = Math.ceil(Math.max(...placed.map((p) => p.up)));
  const down = Math.ceil(Math.max(...placed.map((p) => p.down)));
  const width = half * 2;
  const total = up + down;
  return placed.map((p) => {
    const data = new Uint8ClampedArray(width * total * 4);
    for (let y = 0; y < total; y++) {
      for (let x = 0; x < width; x++) {
        const [r, g, b, a] = sample(p.f, {
          x: (x - half) / p.scale + p.anchor.cx,
          y: (y - up) / p.scale + p.anchor.ground,
        });
        if (a <= 0) continue;
        const i = (y * width + x) * 4;
        data[i] = r / a;
        data[i + 1] = g / a;
        data[i + 2] = b / a;
        data[i + 3] = a * 255;
      }
    }
    return { width, height: total, data };
  });
}
