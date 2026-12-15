// Filter approximations to gpu/shader-painterly.ts. Work on opaque straight
// colors, then put the original coverage back exactly once.
import type { Hatching, Wash } from "../core/compose.js";
import type { PaperSettings, PixelsVersion } from "../scene/nodes.js";
import type { Defs } from "./defs.js";
import { el, fine, num, type El } from "./el.js";

export interface Tile {
  defs: Defs;
  png: (v: PixelsVersion) => string;
  paper: PaperSettings;
  ratio: number;
  x: number;
  y: number;
}

export function texture(a: Tile, opts: { key: string; size: number; data: () => Uint8Array; result: string }): El[] {
  const { size, key, result } = opts;
  const cache = a.defs.paperTiles;
  let href = cache.get(key);
  if (href === undefined) {
    href = a.png({ kind: "pixels", key, width: size, height: size, deps: undefined, data: opts.data() });
    if (cache.size >= 16) cache.clear();
    cache.set(key, href);
  }
  const side = num(size / a.ratio);
  return [
    el("feImage", { href, x: num(a.x), y: num(a.y), width: side, height: side, preserveAspectRatio: "none", result: "tile" }),
    el("feTile", { in: "tile", result }),
  ];
}

function matrix(...[input, result, values]: [string, string, string]): El {
  return el("feColorMatrix", { in: input, type: "matrix", values, result });
}

function opaque(input: string, result: string): El {
  return matrix(input, result, "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0 1");
}

function mix(...[input, other, result, amount]: [string, string, string, number]): El {
  return el("feComposite", { in: input, in2: other, operator: "arithmetic", k2: fine(1 - amount), k3: fine(amount), result });
}

export function wash(...[w, input, paper]: [Wash, string, PaperSettings]): El[] {
  const { bleed = 0, edges = 0.5, granulate = 0.5, blotch = 0.4 } = w;
  const noise = (scale: number, result: string) => el("feTurbulence", { baseFrequency: fine(1 / scale), type: "fractalNoise", numOctaves: "2", seed: String(paper.seed), result });
  const steps: El[] = [];
  if (bleed > 0) {
    steps.push(noise(Math.max(10, 5 * bleed), "drift"),
      el("feDisplacementMap", { in: input, in2: "drift", xChannelSelector: "R", yChannelSelector: "G", scale: num(2 * bleed), result: "bled" }));
    input = "bled";
  }
  steps.push(el("feGaussianBlur", { in: input, stdDeviation: "2", result: "damp" }),
    opaque(input, "pigment"), opaque("damp", "soft"), mix("pigment", "soft", "wet", 0.2));
  // Vary density around 0.5 with two spatial scales. Darken where
  // coverage falls in the small blur (the drying line).
  const strength = blotch + 0.4 * granulate;
  const weight = [strength, 0, 0, 0, 0.5 - 0.5 * strength].map(fine).join(" ");
  steps.push(noise(75, "pool"), noise(paper.scale, "tooth"),
    opaque("pool", "patch"), opaque("tooth", "grain"),
    mix("grain", "patch", "texture", strength ? blotch / strength : 0),
    matrix("texture", "density", `${weight} ${weight} ${weight} 0 0 0 0 1`),
    el("feComposite", { in: input, in2: "damp", operator: "arithmetic", k2: "1", k3: "-1", result: "edge" }));
  steps.push(matrix("edge", "rim", "0 0 0 1 0  0 0 0 1 0  0 0 0 1 0  0 0 0 0 1"),
    el("feComposite", { in: "density", in2: "rim", operator: "arithmetic", k2: "1", k3: num(edges * 1.8), result: "weight" }),
    // c - (c - c*c) * (density - 0.5), with straight colors.
    el("feComposite", { in: "wet", in2: "wet", operator: "arithmetic", k1: "-1", k2: "1", k3: "1", result: "lighter" }),
    el("feComposite", { in: "wet", in2: "wet", operator: "arithmetic", k1: "1", result: "darker" }),
    matrix("weight", "coverage", "0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0"),
    el("feComposite", { in: "darker", in2: "coverage", operator: "in", result: "darkPart" }),
    el("feComposite", { in: "darkPart", in2: "lighter", operator: "over", result: "pooled" }),
    mix("wet", "pooled", "stained", 0.55),
    el("feComposite", { in: "stained", in2: input, operator: "in", result: "wash" }));
  return steps;
}

// Two periodic line families in the red and green channels. Round the
// frequencies to whole cycles per tile so the lines meet across its edges.
function stripes(...[side, spacing, angle]: [number, number, number]): Uint8Array {
  const data = new Uint8Array(side * side * 4);
  for (const [channel, theta] of [angle, angle + 1.15].entries()) {
    const dx = Math.round(-Math.sin(theta) * side / spacing);
    const dy = Math.round(Math.cos(theta) * side / spacing);
    for (let i = 0; i < side * side; i++) {
      const f = ((i % side + 0.5) * dx + (Math.floor(i / side) + 0.5) * dy) / side;
      const d = Math.abs(f - Math.round(f));
      data[4 * i + channel] = Math.round(255 * Math.min(1, Math.max(0, (0.13 - d) * spacing + 0.5)));
      data[4 * i + 3] = 255;
    }
  }
  return data;
}

export function hatch(...[h, input, tile]: [Hatching, string, Tile]): El[] {
  const { amount, angle = 45, spacing = 6 } = h;
  const px = spacing * tile.ratio;
  const steps = texture(tile, { key: `hatch|${px}|${angle}`, size: 256, result: "lines", data: () => stripes(256, px, angle * Math.PI / 180) });
  const k = 0.3 + 0.7 * amount;
  const tone = (threshold: number) => [-0.213 * k * 5, -0.715 * k * 5, -0.072 * k * 5, 0, 5 * (threshold - 1 + k)].map(fine).join(" ");
  steps.push(el("feGaussianBlur", { in: input, stdDeviation: num(0.8 * spacing), result: "tone" }),
    matrix("tone", "families", `${tone(0.7)} ${tone(0.42)} 0 0 0 0 0  0 0 0 0 1`),
    el("feComposite", { in: "families", in2: "lines", operator: "arithmetic", k1: "1", result: "cross" }),
    matrix("cross", "marks", "0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 1 0 0 0"),
    opaque(input, "base"),
    matrix("families", "lift", `0 0 0 0 .96  0 0 0 0 .95  0 0 0 0 .92  ${fine(0.35 * amount)} 0 0 0 0`),
    el("feComposite", { in: "lift", in2: "base", operator: "over", result: "ground" }));
  if (h.color === undefined) steps.push(matrix("base", "ink", ".195 0 0 0 .0455 0 .195 0 0 .0455 0 0 .195 0 .056 0 0 0 0 1"));
  else {
    const c = tile.defs.color(h.color);
    steps.push(el("feFlood", { "flood-color": c.color, "flood-opacity": num(c.opacity), result: "ink" }));
  }
  steps.push(el("feComposite", { in: "ink", in2: "marks", operator: "in", result: "pencil" }),
    el("feComposite", { in: "pencil", in2: "ground", operator: "over", result: "lined" }),
    mix("ground", "lined", "hatched", amount),
    el("feComposite", { in: "hatched", in2: input, operator: "in", result: "hatch" }));
  return steps;
}
