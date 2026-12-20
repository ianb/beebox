// An indexed 2D painting. The pen writes material, tone and two signed
// facing components into its RGB bytes. The fourth byte marks coverage.
import { SketchUsageError } from "./errors.js";
import { pixelPen, type PixelBuffer, type PixelPen } from "./pixel-pen.js";
import type { Vec2 } from "./tea.js";

export interface PixelMaterial {
  readonly palette: readonly number[];
  /** Strength of the broad light, the traveling highlight and the back light. */
  readonly diffuse?: number;
  readonly shine?: number;
  readonly transmission?: number;
  /** Higher values narrow the highlight. */
  readonly sharpness?: number;
  /** Lowest allowed palette index for a lit pixel. */
  readonly floor?: number;
}
export interface PixelLamp {
  readonly at: Vec2;
  readonly reach: number;
  readonly power?: number;
  /** Fraction of this lamp reaching a given pixel, before material response. */
  readonly visibility?: (x: number, y: number) => number;
}
export interface PixelLighting {
  readonly lights: readonly PixelLamp[];
  /** Signed offset in palette steps, applied once. */
  readonly base?: number;
  readonly dither?: number;
}
export interface PixelMark {
  readonly step: number;
  readonly facing?: Vec2 | "fixed";
}
export interface PixelSurface<K extends string> {
  readonly pen: PixelPen;
  readonly ink: (material: K, mark: PixelMark) => number;
  /** Repaint existing pixels, retaining their facing and protected ink. */
  readonly decorate: (material: K, draw: (pen: PixelPen) => void) => void;
  readonly light: (options: PixelLighting) => PixelBuffer;
}

function check(ok: boolean, detail: string): void {
  if (!ok) throw new SketchUsageError({ detail: "pixelSurface: " + detail });
}
function unit(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && n <= 1;
}
function validate(material: PixelMaterial) {
  const { palette, diffuse = 1, shine = 0, transmission = 0, sharpness = 12, floor = 0 } = material;
  check(palette.length > 0 && palette.length <= 256 &&
    Array.from(palette).every(c => Number.isInteger(c) && c >= 0 && c <= 0xffffff), "use 1 to 256 packed RGB colors");
  check(Number.isInteger(floor) && floor >= 0 && floor < palette.length, "floor must index the palette");
  check([diffuse, shine, transmission].every(unit), "diffuse, shine and transmission must be in 0..1");
  check(Number.isFinite(sharpness) && sharpness > 0, "sharpness must be positive");
  return { palette: [...palette], diffuse, shine, transmission, sharpness, floor };
}
function encode(facing?: Vec2 | "fixed"): number {
  const f = facing ?? [0, 0];
  if (f === "fixed") return 0;
  check(unit(Math.abs(f[0])) && unit(Math.abs(f[1])), "facing components must be in -1..1");
  const quantize = (v: number) => Math.sign(v) * Math.round(7 * Math.abs(v));
  return 16 * (8 + quantize(f[0])) + 8 + quantize(f[1]);
}

function checkLights(lights: readonly PixelLamp[]) {
  for (const lamp of lights) {
    check(Number.isFinite(lamp.at[0]) && Number.isFinite(lamp.at[1]) && Number.isFinite(lamp.reach) && lamp.reach > 0 &&
      Number.isFinite(lamp.power ?? 1) && (lamp.power ?? 1) >= 0, "invalid lamp position, reach or power");
  }
}

export function pixelSurface<K extends string>(
  size: { readonly width: number; readonly height: number },
  materials: Readonly<Record<K, PixelMaterial>>,
): PixelSurface<K> {
  const { width, height } = size;
  check([width, height].every(n => Number.isInteger(n) && n > 0 && n <= 4096), "size must be 1..4096 per axis");
  const names: K[] = [];
  for (const key in materials) if (Object.hasOwn(materials, key)) names.push(key);
  check(names.length > 0 && names.length <= 256, "provide 1 to 256 materials");
  const paints = names.map(name => validate(materials[name]));
  const slots = new Map(names.map((name, index) => [name, index]));
  const marks = new Uint8ClampedArray(width * height * 4);
  const pen = pixelPen({ width, height, data: marks });
  function ink(name: K, mark: PixelMark): number {
    const id = slots.get(name);
    if (id === undefined) throw new SketchUsageError({ detail: "Unknown pixel material " + name });
    check(Number.isInteger(mark.step) && mark.step >= 0 && mark.step < (paints[id]?.palette.length ?? 0),
      "step must index the material palette");
    return (id << 16) | (mark.step << 8) | encode(mark.facing);
  }
  function decorate(name: K, draw: (overlay: PixelPen) => void) {
    const target = slots.get(name);
    if (target === undefined) throw new SketchUsageError({ detail: "Unknown pixel material " + name });
    const overlay = new Uint8ClampedArray(marks.length);
    draw(pixelPen({ width, height, data: overlay }));
    for (let i = 0; i < marks.length; i += 4) {
      if (!overlay[i + 3] || !marks[i + 3] || !marks[i + 2] || marks[i] !== target) continue;
      const paint = paints[overlay[i] ?? 0];
      if (!paint || (overlay[i + 1] ?? 0) >= paint.palette.length)
        throw new SketchUsageError({ detail: "Use ink from this surface when decorating" });
      marks[i] = overlay[i] ?? 0;
      marks[i + 1] = overlay[i + 1] ?? 0;
    }
  }
  function light(options: PixelLighting): PixelBuffer {
    const { base = 0, dither = 0, lights } = options;
    check(Number.isFinite(base) && unit(dither), "use a finite base and dither in 0..1");
    checkLights(lights);
    const data = new Uint8ClampedArray(marks.length);
    for (let i = 0; i < marks.length; i += 4) {
      if (!marks[i + 3]) continue;
      const material = paints[marks[i] ?? 0];
      const value = marks[i + 1] ?? 0;
      if (!material || value >= material.palette.length) throw new SketchUsageError({ detail: "Use surface ink with the surface pen" });
      const facing = marks[i + 2] ?? 0;
      let step = value;
      if (facing) {
        const x = (i / 4) % width, y = Math.floor(i / 4 / width);
        const fx = ((facing >> 4) - 8) / 7, fy = ((facing & 15) - 8) / 7;
        let energy = 0;
        for (const lamp of lights) {
          const dx = lamp.at[0] - x, dy = lamp.at[1] - y;
          const distance = Math.hypot(dx, dy);
          if (distance >= lamp.reach) continue;
          const visibility = lamp.visibility?.(x, y) ?? 1;
          if (!unit(visibility)) throw new SketchUsageError({ detail: "Lamp visibility must be in 0..1" });
          const facingLight = (fx * dx + fy * dy) / (distance + 1);
          const diffuse = Math.max(0, Math.min(1, .48 + .65 * facingLight));
          // Move the highlight toward the source in drawing space.
          const sx = fx - .68 * dx / (distance + 1), sy = fy - .68 * dy / (distance + 1);
          const spec = material.shine ? material.shine * Math.exp(-material.sharpness * (sx * sx + sy * sy)) : 0;
          const through = material.transmission * Math.max(0, -facingLight);
          energy += visibility * (1 - distance / lamp.reach) * (lamp.power ?? 1) *
            (material.diffuse * diffuse + spec + through);
        }
        const last = material.palette.length - 1;
        const bias = ((x + y) % 2 ? .25 : -.25) * dither;
        step = Math.min(last, Math.max(material.floor, Math.round(value + base + energy * last + bias)));
      }
      const rgb = material.palette[step] ?? 0;
      data[i] = rgb >> 16;
      data[i + 1] = (rgb >> 8) & 255;
      data[i + 2] = rgb & 255;
      data[i + 3] = 255;
    }
    return { width, height, data };
  }
  return { pen, ink, decorate, light };
}
