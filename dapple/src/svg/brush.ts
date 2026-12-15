// Read the same prepared contours as gpu/shader-brush.ts. The brush space
// makes the tip round even under shear. Return to local space before
// applying paint, grain, clipping or a shape filter.
import { evalEnvelope } from "../core/brush/envelope.js";
import { NIB, nibOf } from "../core/brush/presets.js";
import { rand } from "../core/brush/random.js";
import type { InkBrush, StampBrush } from "../core/brush/types.js";
import { BrushExpander, POINT_WORDS, type PreparedContour, type Prepared } from "../scene/brush/expand.js";
import { brushGrowth } from "../scene/brush-reach.js";
import { transformed } from "../scene/bounds.js";
import { pad } from "../scene/box.js";
import { keyOf } from "../scene/hash.js";
import { invert, mul } from "../scene/mat.js";
import { needsShapeLayer } from "../scene/nodes.js";
import type { Mat, PaperSettings, ShapeNode } from "../scene/nodes.js";
import { PAPER_PERIOD, paperAt, paperParams } from "../scene/paper.js";
import { regionOf, type Defs, type FilterRegion } from "./defs.js";
import { el, fine, matAttr, num, type Attrs, type El } from "./el.js";
import type { SvgDeps } from "./lower.js";

interface Context {
  defs: Defs;
  deps: SvgDeps;
  ratio: number;
  matrix: Mat;
}

function samples(c: PreparedContour, wobble: number) {
  const words = new Uint32Array(c.geom.buffer);
  const points = [];
  let j = 0;
  for (let i = 0; i < c.count; i++) {
    const s = c.count === 1 ? 0 : i + 1 === c.count ? c.total : i * c.step;
    while (j + 2 * POINT_WORDS < words.length && (words[j + POINT_WORDS + 3] ?? Infinity) <= i) j += POINT_WORDS;
    const x = c.geom[j] ?? 0;
    const y = c.geom[j + 1] ?? 0;
    const dx = (c.geom[j + POINT_WORDS] ?? x) - x;
    const dy = (c.geom[j + POINT_WORDS + 1] ?? y) - y;
    const length = Math.hypot(dx, dy);
    const nx = length ? dy / length : 0;
    const ny = length ? -dx / length : -1;
    const u = length ? Math.min(1, Math.max(0, (s - (c.geom[j + 2] ?? 0)) / length)) : 0;
    const random = (channel: number) => rand(c.seed, { channel, index: i });
    let offset = 0;
    if (wobble) {
      const t = s / c.cell;
      const k = Math.floor(t);
      const f = t - k;
      const r = (index: number) => rand(c.seed, { channel: 1, index: c.period ? index % c.period : index });
      offset = wobble * (2 * (r(k) + (r(k + 1) - r(k)) * f * f * (3 - 2 * f)) - 1);
    }
    const p = evalEnvelope(c.pressure, c.total ? s / c.total : 0);
    points.push({ x: c.origin[0] + x + dx * u + nx * offset, y: c.origin[1] + y + dy * u + ny * offset, nx, ny, p, random });
  }
  return points;
}

interface Disc { x: number; y: number; r: number; alpha: number }
const xy = (x: number, y: number) => num(x) + " " + num(y);

// Every capsule winds the same way. One nonzero path therefore paints
// self-crossings and joins once, including the two ends of a closed loop.
function capsule(a: Disc, b: Disc): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const arc = (r: number) => `A${xy(r, r)} 0 0 1 `;
  if (length <= Math.abs(a.r - b.r)) {
    const { x, y, r } = a.r >= b.r ? a : b;
    return `M${xy(x - r, y)}${arc(r)}${xy(x + r, y)}${arc(r)}${xy(x - r, y)}Z`;
  }
  const end = (d: Disc, sign: number) => xy(d.x + sign * d.r * dy / length, d.y - sign * d.r * dx / length);
  return `M${end(a, 1)}L${end(b, 1)}${arc(b.r)}${end(b, -1)}L${end(a, -1)}${arc(a.r)}${end(a, 1)}Z`;
}

function ink(p: Prepared, b: InkBrush): El[] {
  const paths = new Map<number, string[]>();
  for (const c of p.contours) {
    const discs = samples(c, p.wobble).map(({ x, y, p: pressure }) => ({
      x, y, r: p.width / (1 + b.thinning) * (0.5 - b.thinning * (0.5 - pressure)),
      alpha: 1 - (b.opacityByPressure ?? 0) * (1 - pressure),
    }));
    for (const [i, a] of discs.entries()) {
      const next = discs[i + 1];
      if (!next && i) break;
      const end = next ?? a;
      const level = Math.round(255 * (a.alpha + end.alpha) / 2);
      const parts = paths.get(level) ?? [];
      parts.push(capsule(a, end));
      paths.set(level, parts);
    }
  }
  return [...paths].map(([v, parts]) => el("path", { d: parts.join(""), fill: `rgb(${v},${v},${v})`, ...(b.opacityByPressure ? { style: "mix-blend-mode:lighten" } : {}) }));
}

// The shader shifts hue and lightness in HSL. CSS does the inverse conversion.
function shifted(...[base, hue, light]: [NonNullable<Prepared["base"]>, number, number]): string {
  const { r, g, b } = base;
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const d = hi - lo;
  const l = (hi + lo) / 510;
  const s = d ? d / (255 * (1 - Math.abs(2 * l - 1))) : 0;
  const h = d ? (hi === r ? (g - b) / d : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 : 0;
  return `hsl(${num(h + hue)},${num(s * 100)}%,${num(100 * Math.min(1, Math.max(0, l + light)))}%)`;
}

function stamps(...[p, b, defs]: [Prepared, StampBrush, Defs]): El[] {
  const out: El[] = [];
  for (const c of p.contours) {
    for (const s of samples(c, p.wobble)) {
      const r = p.width / 2 * (1 - b.sizeByPressure * (1 - s.p)) * (1 + b.sizeJitter * (s.random(11) - 0.5));
      const alpha = b.flow * (1 - b.opacityByPressure * (1 - s.p));
      if (r <= 0.05 || !alpha) continue;
      const off = b.scatter * p.width * (s.random(12) - 0.5);
      let fill = p.base ? shifted(p.base, (b.hueJitter ?? 0) * (2 * s.random(13) - 1), (b.lightJitter ?? 0) * (2 * s.random(14) - 1)) : "white";
      if (b.tip === "soft") {
        const id = defs.keyed("tip|" + fill, "g", gid => el("radialGradient", { id: gid }, [
          el("stop", { offset: "0", "stop-color": fill }), el("stop", { offset: "1", "stop-color": fill, "stop-opacity": "0" }),
        ]));
        fill = `url(#${id})`;
      }
      out.push(el("circle", { cx: num(s.x + off * s.nx), cy: num(s.y + off * s.ny), r: fine(r), opacity: fine(alpha), fill }));
    }
  }
  return out;
}

// A pattern definition shares one PNG across marks, even at different
// positions. Grain subtracts alpha, unlike the paper effect on colors.
function grainMask(...[a, paper, grain, region]: [Context, PaperSettings, number, FilterRegion]): string {
  const p = paperParams(paper, a.ratio);
  const key = "grain|" + keyOf([p, grain, a.ratio]);
  const id = a.defs.keyed(key, "p", pid => {
    const size = PAPER_PERIOD;
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) data[i * 4 + 3] = Math.round(255 * (1 - grain * paperAt(p, i % size, Math.floor(i / size))));
    const href = a.deps.png({ kind: "pixels", key, width: size, height: size, data, deps: undefined });
    const side = fine(size / a.ratio);
    return el("pattern", { id: pid, patternUnits: "userSpaceOnUse", width: side, height: side }, [
      el("image", { href, width: side, height: side }),
    ]);
  });
  return a.defs.keyed(key + keyOf(region), "m", mid => el("mask", { id: mid, maskUnits: "userSpaceOnUse", "mask-type": "alpha", ...region },
    [el("rect", { ...region, fill: `url(#${id})` })]));
}

export function brushMark(n: ShapeNode, a: Context): El | undefined {
  const { brush: stroke, strokeWidth, stroke: paint } = n.style;
  const m = a.matrix;
  const inverse = invert([m[0], m[1], m[2], m[3], 0, 0]);
  if (!stroke || !paint || !inverse) return undefined;
  const ex = new BrushExpander({ enabled: false }).expand({ geom: n.geom, strokeWidth, stroke, paint, linear: m, colors: a.deps.colors });
  if (!ex || (ex.set.kind !== "ink" && ex.set.kind !== "stamp")) return undefined;
  const local = mul(inverse, ex.q);
  const { prepared: p, brush: b } = ex.set;
  const region = regionOf(transformed(local, pad(p.box, brushGrowth(b, p.width))));
  const kids = b.kind === "ink" ? ink(p, b) : stamps(p, b, a.defs);
  if (kids.length === 0) return undefined;
  const marks = el("g", { transform: matAttr(local), style: "isolation:isolate" }, kids);
  let body = marks;
  if (!p.base) {
    const type = b.kind === "ink" && b.opacityByPressure ? "luminance" : "alpha";
    const mask = a.defs.keyed("mark|" + ex.key + matAttr(local), "m", id =>
      el("mask", { id, maskUnits: "userSpaceOnUse", "mask-type": type, ...region }, [marks]));
    body = el("rect", { ...region, ...a.defs.paint(paint, "fill"), mask: `url(#${mask})` });
  }
  // Round marker strokes get one translucent coat. The SVG paper
  // mask would erase whole patches of graphite at full strength.
  const nib = nibOf(b);
  const amount = nib === NIB.pencil ? 0.35 * b.grain : b.grain;
  const opacity = nib === NIB.marker ? 0.62 * b.opacity : b.opacity;
  const grain: Attrs = amount ? { mask: `url(#${grainMask(a, stroke.paper, amount, region)})` } : {};
  return el("g", { ...grain, opacity: fine(opacity * (p.base?.a ?? 1) * (needsShapeLayer(n.style) ? 1 : n.style.opacity)) }, [body]);
}
