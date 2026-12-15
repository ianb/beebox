// R2 and R5. The color chain reads the previous stage, but the two
// silhouettes underneath it both read the original, unblurred alpha.
import type { Effects } from "../core/compose.js";
import { effectsReach, type Box } from "../scene/bounds.js";
import { DEFAULT_PAPER, type PaperSettings, type PixelsVersion } from "../scene/nodes.js";
import { PAPER_PERIOD, paperParams, paperTile } from "../scene/paper.js";
import { keyOf } from "../scene/hash.js";
import type { Defs } from "./defs.js";
import { el, fine, num, type El } from "./el.js";
import { hatch, texture, wash } from "./painterly.js";
import { effects, unsupportedKinds } from "./coverage.js";

function adjustments(e: Effects): El[] {
  const out: El[] = [];
  // Keep a primitive per adjustment so each result is clamped before the next.
  if (e.hue !== undefined) out.push(el("feColorMatrix", { type: "hueRotate", values: fine(e.hue) }));
  if (e.saturation !== undefined) out.push(el("feColorMatrix", { type: "saturate", values: fine(e.saturation) }));
  function linear(slope: number, intercept: number): El {
    return el("feComponentTransfer", {}, ["R", "G", "B"].map(c => el("feFunc" + c, { type: "linear", slope: fine(slope), intercept: fine(intercept) })));
  }
  if (e.brightness !== undefined) out.push(linear(e.brightness, 0));
  if (e.contrast !== undefined) out.push(linear(e.contrast, 0.5 * (1 - e.contrast)));
  function toward(v: number, rgb: number[]): El {
    const values = rgb.flatMap((c, i) => [v * c + (i % 4 === 0 ? 1 - v : 0), ...(i % 3 === 2 ? [0, 0] : [])]);
    return el("feColorMatrix", { type: "matrix", values: [...values, 0, 0, 0, 1, 0].map(fine).join(" ") });
  }
  if (e.grayscale !== undefined) out.push(toward(e.grayscale, [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722]));
  if (e.sepia !== undefined) out.push(toward(e.sepia, [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131]));
  if (e.invert !== undefined) out.push(linear(1 - 2 * e.invert, e.invert));
  return out;
}

function under(...[defs, e, last]: [Defs, Effects, string]): El[] {
  const out: El[] = [];
  const layers: string[] = [];
  for (const name of ["glow", "shadow"] as const) {
    const s = e[name];
    if (!s) continue;
    const c = defs.color(s.color);
    let alpha = "SourceAlpha";
    if (s.blur) {
      out.push(el("feGaussianBlur", { in: alpha, stdDeviation: fine(s.blur), result: name + "Blur" }));
      alpha = name + "Blur";
    }
    if (name === "glow") {
      // 1 - (1 - a)^strength, including fractional strengths.
      const invert = (input: string, result: string) => el("feComponentTransfer", { in: input, result }, [el("feFuncA", { type: "linear", slope: "-1", intercept: "1" })]);
      out.push(invert(alpha, "inverse"), el("feComponentTransfer", { in: "inverse", result: "power" },
        [el("feFuncA", { type: "gamma", amplitude: "1", exponent: fine(e.glow?.strength ?? 2), offset: "0" })]), invert("power", "halo"));
      alpha = "halo";
    } else {
      out.push(el("feOffset", { in: alpha, dx: num(e.shadow?.x ?? 0), dy: num(e.shadow?.y ?? 0), result: "offset" }));
      alpha = "offset";
    }
    out.push(el("feFlood", { "flood-color": c.color, "flood-opacity": fine(c.opacity), result: "tint" }),
      el("feComposite", { in: "tint", in2: alpha, operator: "in", result: name }));
    layers.push(name);
  }
  if (layers.length > 0) out.push(el("feMerge", {}, [...layers, last].map(input => el("feMergeNode", { in: input }))));
  return out;
}

export function effectsFilter(defs: Defs, a: { effects: Effects; paper: PaperSettings | undefined; ratio: number; box: Box | null; png: (v: PixelsVersion) => string }) {
  const e = a.effects;
  const unsupported = unsupportedKinds.filter(k => Object.hasOwn(effects, k) && Reflect.get(e, k) !== undefined);
  if (!a.box) return { id: undefined, unsupported };
  const [sx, sy] = typeof e.blur === "number" ? [e.blur, e.blur] : e.blur ?? [0, 0];
  const amount = e.paper ?? 0;
  const colors = adjustments(e);
  const hatching = e.hatching?.amount ? e.hatching : undefined;
  if (colors.length === 0 && !sx && !sy && !amount && !e.wash && !hatching && !e.glow && !e.shadow) return { id: undefined, unsupported };
  const reach = effectsReach(e);
  let x = Math.floor(a.box.x0 - reach) - 1;
  let y = Math.floor(a.box.y0 - reach) - 1;
  let right = Math.ceil(a.box.x1 + reach) + 1;
  let bottom = Math.ceil(a.box.y1 + reach) + 1;
  const paper = a.paper ?? DEFAULT_PAPER;
  let tx = 0;
  let ty = 0;
  if (amount || hatching) {
    const t = PAPER_PERIOD / a.ratio;
    // Some viewers crop feImage to the viewport before feTile. Put a
    // whole period near the center of the art, at the same paper phase.
    tx = Math.floor((x + right) / (2 * t)) * t;
    ty = Math.floor((y + bottom) / (2 * t)) * t;
    x = Math.min(x, tx);
    y = Math.min(y, ty);
    right = Math.max(right, tx + t);
    bottom = Math.max(bottom, ty + t);
  }
  const region = { x: num(x), y: num(y), width: num(right - x), height: num(bottom - y) };
  const id = defs.keyed("fx|" + keyOf([e, region, paper, a.ratio, tx, ty]), "f", fid => {
    const prims = colors;
    let last = "SourceGraphic";
    const adjusted = prims.at(-1);
    if (adjusted) {
      last = "adjusted";
      adjusted.attrs.result = last;
    }
    if (sx || sy) {
      prims.push(el("feGaussianBlur", { in: last, stdDeviation: sx === sy ? num(sx) : `${num(sx)} ${num(sy)}`, result: "blur" }));
      last = "blur";
    }
    const tile = { defs, png: a.png, paper, ratio: a.ratio, x: tx, y: ty };
    if (e.wash) {
      prims.push(...wash(e.wash, last, paper));
      last = "wash";
    }
    if (hatching) {
      prims.push(...hatch(hatching, last, tile));
      last = "hatch";
    }
    if (amount) {
      const p = paperParams(paper, a.ratio);
      prims.push(...texture(tile, { key: "paper|" + keyOf([p, amount]), size: PAPER_PERIOD, data: () => paperTile(p, amount), result: "paper" }),
        el("feComposite", { in: last, in2: "paper", operator: "arithmetic", k1: "1", k2: "0", k3: "0", k4: "0", result: "grainColor" }));
      last = "grainColor";
    }
    prims.push(...under(defs, e, last));
    return el("filter", { id: fid, "color-interpolation-filters": "sRGB", filterUnits: "userSpaceOnUse", ...region }, prims);
  });
  return { id, unsupported };
}
