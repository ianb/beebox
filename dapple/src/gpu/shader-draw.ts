// WGSL for coverage and drawing. Ported from the Stage 3 probes:
// - edgeWgsl: the geometry probe's exact-area coverage atlas. Each polygon
//   edge draws a quad from the edge to its slot's right side and adds, per
//   pixel, the signed area of the pixel right of the edge (closed form). The
//   sum is the exact covered area with nonzero winding. Edges are in their
//   piece's own pixels and the slot only places the quad, so coverage does not
//   depend on where the piece is packed.
// - DRAW_WGSL: the compositing probe's draw shader, reading coverage from the
//   atlas instead of looping over edges. A draw is one quad over its box in the
//   target layer; layers are premultiplied rgba8unorm. A draw's source (`src`)
//   is a coverage piece (0), a layer (1, with a mask 2; its color holds a
//   placement's tint), a brushed mark in the
//   mark atlas painted (3) or carrying its own colors (4), a glyph cell (5),
//   a turned symbol's layer sampled bilinearly through an affine map (6), or
//   an axis-aligned rectangle's piece, covering each pixel by its overlap with
//   the rectangle, summed as the atlas sums its two upright edges, with no
//   atlas cell (7).
//   Brushed marks lose grain to the paper and take their opacity here, once.
//   In a lit group's material layers (R8) a draw's color is replaced by its
//   material (`mat`), keeping the paint's alpha, so material composites by
//   coverage exactly as color does.
// - drawWgsl(true): the same shader for testing mode's faint-mark check. A draw
//   whose record carries a peak index (clipA.z, 1 and up) also writes its
//   resolved alpha (paint alpha × coverage × paper grain × brush opacity) into
//   that slot of a storage buffer with an atomic max, at each pixel the mark
//   covers and its clip lets through. The clip's own coverage is left out of the
//   alpha. A slot holds 1 for alpha 0, so 0 means that no such pixel exists. Its
//   color output is the plain shader's.
import { NIB } from "../core/brush/presets.js";
import { MEDIA_DRAW } from "./shader-media.js";
import { COMPOSE_WGSL } from "./shader-compose.js";
import { GRADIENT_WGSL } from "./shader-gradient.js";
import { PAPER_WGSL } from "./shader-paper.js";

/** 32-bit words per draw record (the WGSL `Draw` struct). */
export const WORDS = 76;

// `area` as four digits (edgeWgsl).
const SPLIT_AREA = /* wgsl */ `let d0 = round(area * 8.0) / 8.0;
  let d1 = round((area - d0) * 128.0) / 128.0;
  let d2 = round((area - d0 - d1) * 2048.0) / 2048.0;
  let d3 = round((area - d0 - d1 - d2) * 32768.0);
  return sgn * vec4f(d0, d1, d2, d3);`;

/**
 * The atlas's edge shader. With `split` (an rgba16float page, where the device cannot blend r32float), each area is
 * rounded to 1/32768 and goes in as four signed digits, in units of 1/8, 1/128, 1/2048 and 1/32768. A digit is at most
 * 8 units and a half float holds every whole number to 2048, so no channel's running sum rounds while at most 255 edges
 * reach a pixel (an edge reaches the pixels it crosses and those right of it in its rows). The last digit is stored in
 * whole units (as a fraction it would be a subnormal half float) on a page cleared to 1, the value an r32float page
 * reads there: `cover` reads both formats alike.
 */
export function edgeWgsl(split: boolean): string {
  return /* wgsl */ `
struct U { size: vec4f };
@group(0) @binding(0) var<uniform> u: U;
struct SegOut { @builtin(position) pos: vec4f, @location(0) @interpolate(flat) seg: vec4f, @location(1) @interpolate(flat) slot: vec2f };
// seg: the edge in its piece's pixels; at: the slot's corner on the page, and the piece's width.
@vertex fn segVs(@builtin(vertex_index) vi: u32, @location(0) seg: vec4f, @location(1) at: vec4f) -> SegOut {
  let x0 = floor(min(seg.x, seg.z)); let y0 = floor(min(seg.y, seg.w)); let y1 = ceil(max(seg.y, seg.w));
  var c = array(vec2f(0,0), vec2f(1,0), vec2f(0,1), vec2f(0,1), vec2f(1,0), vec2f(1,1));
  let k = c[vi];
  let p = vec2f(mix(x0, at.z, k.x), mix(y0, y1, k.y)) + at.xy;
  var o: SegOut; o.pos = vec4f(p.x / u.size.x * 2 - 1, 1 - p.y / u.size.y * 2, 0, 1); o.seg = seg; o.slot = at.xy; return o;
}
fn G(f: f32) -> f32 { if (f <= 0) { return 0.0; } if (f >= 1) { return f - 0.5; } return 0.5 * f * f; }
@fragment fn segFs(i: SegOut) -> @location(0) vec4f {
  // The pixel in its piece's own pixels, in integers (no reassociation can mix the slot in).
  let lp = vec2f(vec2i(floor(i.pos.xy)) - vec2i(i.slot));
  let px = lp.x; let py = lp.y;
  var a = i.seg.xy; var b = i.seg.zw; var sgn = 1.0;
  if (a.y > b.y) { let t = a; a = b; b = t; sgn = -1.0; }
  let ya = max(py, a.y); let yb = min(py + 1, b.y);
  if (yb <= ya) { return vec4f(0); }
  let dxdy = (b.x - a.x) / (b.y - a.y);
  let fa = px + 1 - (a.x + (ya - a.y) * dxdy);
  let fb = px + 1 - (a.x + (yb - a.y) * dxdy);
  var area: f32;
  if (min(fa, fb) >= 1) { area = yb - ya; }
  else if (max(fa, fb) <= 0) { area = 0.0; }
  else if (abs(fb - fa) < 1e-3) { area = clamp(0.5 * (fa + fb), 0, 1) * (yb - ya); }
  else { area = (G(fb) - G(fa)) / (fb - fa) * (yb - ya); }
  ${split ? SPLIT_AREA : "return vec4f(sgn * area, 0, 0, 0);"}
}
`;
}

// Testing mode: the peak slots, and the write into them.
const PEAK_BINDING = /* wgsl */ "@group(2) @binding(0) var<storage, read_write> peaks: array<atomic<u32>>;";
const PEAK_WRITE = /* wgsl */ "if (d.clipA.z > 0 && markAt(d, pix).a > 0 && (d.clipO.z == 0 || clipAt(d, pix) > 0)) { atomicMax(&peaks[u32(d.clipA.z)], 1 + u32(round(clamp(s.a * *cov, 0.0, 1.0) * 65534.0))); }";

// An axis-aligned rectangle (src 7).
const RECT_WGSL = /* wgsl */ `
// An axis-aligned rectangle (covA: x0, y0, x1, y1 in its piece's pixels, as the atlas places edges): each upright
// edge's area right of it times the pixel's rows inside, left minus right, as the atlas's edge passes add them.
fn rectCover(d: Draw, pix: vec2f) -> f32 {
  let q = pix - d.covO.xy;
  if (q.x < 0 || q.y < 0 || q.x >= d.covO.z || q.y >= d.covO.w) { return 0.0; }
  let h = max(min(q.y + 1, d.covA.w) - max(q.y, d.covA.y), 0.0);
  return min(abs(clamp(q.x + 1 - d.covA.x, 0.0, 1.0) * h - clamp(q.x + 1 - d.covA.z, 0.0, 1.0) * h), 1.0);
}
`;

/** The draw shader; with `peaks`, the testing-mode variant that also writes each marked draw's peak alpha. */
export function drawWgsl(peaks: boolean): string {
  return /* wgsl */ `
struct Draw {
  box: vec4f, tgt: vec4f, color: vec4f, inv0: vec4f, inv1: vec4f, grad: vec4f,
  covO: vec4f, covA: vec4f, srcO: vec4f, maskO: vec4f, clipO: vec4f, bdO: vec4f,
  pap0: vec4f, pap1: vec4f, pap2: vec4f,
  kind: u32, mode: u32, stopStart: u32, stopCount: u32,
  src: u32, seed: u32, pwidth: i32, opacity: f32,
  mat: vec4f,
  clipA: vec4f,
};
@group(0) @binding(0) var<storage, read> draws: array<Draw>;
@group(0) @binding(1) var<storage, read> stops: array<vec4f>;
@group(0) @binding(2) var<storage, read> clipEdges: array<vec4f>;
@group(1) @binding(0) var srcT: texture_2d<f32>;
@group(1) @binding(1) var maskT: texture_2d<f32>;
@group(1) @binding(2) var clipT: texture_2d<f32>;
@group(1) @binding(3) var bdT: texture_2d<f32>;
@group(1) @binding(4) var atlasT: texture_2d<f32>;
@group(1) @binding(5) var auxT: texture_2d<f32>;
@group(1) @binding(6) var imgT: texture_2d<f32>;
${peaks ? PEAK_BINDING : ""}

struct VOut { @builtin(position) pos: vec4f, @location(0) @interpolate(flat) id: u32 };
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let d = draws[ii];
  var c = array(vec2f(0,0), vec2f(1,0), vec2f(0,1), vec2f(0,1), vec2f(1,0), vec2f(1,1));
  let p = mix(d.box.xy, d.box.zw, c[vi]);
  let t = (p - d.tgt.xy) / d.tgt.zw;
  var o: VOut; o.pos = vec4f(t.x * 2 - 1, 1 - t.y * 2, 0, 1); o.id = ii; return o;
}
// A texel of a layer whose texel (0,0) sits at target pixel o.xy; outside its o.zw size, transparent.
fn ld(t: texture_2d<f32>, p: vec2f, o: vec4f) -> vec4f {
  let q = p - o.xy;
  if (q.x < 0 || q.y < 0 || q.x >= o.z || q.y >= o.w) { return vec4f(0); }
  return textureLoad(t, vec2i(q), 0);
}
// Texel q of the o.zw cell at o.xy in t: outside the cell transparent, or the nearest edge texel.
fn texel(t: texture_2d<f32>, q: vec2i, o: vec4f, edge: bool) -> vec4f {
  var k = q;
  if (edge) { k = clamp(q, vec2i(0), vec2i(o.zw) - 1); }
  else if (q.x < 0 || q.y < 0 || q.x >= i32(o.z) || q.y >= i32(o.w)) { return vec4f(0); }
  return textureLoad(t, k + vec2i(o.xy), 0);
}
// Bilinear sample of that cell at p (texel centers at half-integers).
fn bilinear(t: texture_2d<f32>, p: vec2f, o: vec4f, edge: bool) -> vec4f {
  let g = p - 0.5; let i = floor(g); let f = g - i; let q = vec2i(i);
  let a = texel(t, q, o, edge); let b = texel(t, q + vec2i(1, 0), o, edge);
  let c = texel(t, q + vec2i(0, 1), o, edge); let e = texel(t, q + vec2i(1, 1), o, edge);
  return mix(mix(a, b, f.x), mix(c, e, f.x), f.y);
}
fn cover(d: Draw, pix: vec2f) -> f32 {
  let q = pix - d.covO.xy;
  if (q.x < 0 || q.y < 0 || q.x >= d.covO.z || q.y >= d.covO.w) { return 0.0; }
  // The digits' sums (edgeWgsl). A one-channel page reads (area, 0, 0, 1).
  let sum = textureLoad(atlasT, vec2i(q + d.covA.xy), 0);
  return min(abs(sum.r + sum.g + sum.b + (sum.a - 1.0) / 32768.0), 1.0);
}
${RECT_WGSL}
fn markAt(d: Draw, pix: vec2f) -> vec4f {
  let q = pix - d.covO.xy;
  if (q.x < 0 || q.y < 0 || q.x >= d.covO.z || q.y >= d.covO.w) { return vec4f(0); }
  return textureLoad(auxT, vec2i(q + d.covA.xy), 0);
}
// pap0, pap1.xy: an affine map of the pixel center (to the paper, or to a glyph cell's texels).
fn mapped(d: Draw, pix: vec2f) -> vec2f {
  let p = pix + 0.5;
  return vec2f(d.pap0.x * p.x + d.pap0.z * p.y + d.pap1.x, d.pap0.y * p.x + d.pap0.w * p.y + d.pap1.y);
}
${GRADIENT_WGSL}
fn paint(d: Draw, pix: vec2f) -> vec4f {
  if (d.kind == 0u) { return d.color; }
  let p = pix + 0.5;
  let l = vec2f(d.inv0.x * p.x + d.inv0.z * p.y + d.inv1.x, d.inv0.y * p.x + d.inv0.w * p.y + d.inv1.y);
  if (d.kind == 3u) { return bilinear(imgT, l, vec4f(vec2f(0), vec2f(textureDimensions(imgT))), true); }
  return gradient(l, d.kind, d.grad, d.inv1.z, d.stopStart, d.stopCount);
}
${MEDIA_DRAW}
fn source(d: Draw, pix: vec2f, cov: ptr<function, f32>) -> vec4f {
  var s: vec4f;
  switch d.src {
    case 0u: { *cov = cover(d, pix); s = paint(d, pix); }
    case 1u, 2u: {
      *cov = 1.0;
      s = ld(srcT, pix, d.srcO) * d.opacity;
      // A placement's multiply (by its alpha), then its tint: the colors move toward it by its alpha, the layer's alpha kept (zero: none).
      s = vec4f(s.rgb * mix(vec3f(1.0), d.inv0.rgb, d.inv0.a), s.a);
      s = vec4f(mix(s.rgb, d.color.rgb * s.a, d.color.a), s.a);
      if (d.src == 2u) { s = s * ld(maskT, pix, d.maskO).a; }
    }
    case 6u: {
      *cov = 1.0;
      // Whole-pixel offsets first, exactly: the inverse map then sees the same input wherever the placement moves.
      let q = pix + 0.5 - d.srcO.xy;
      let u = vec2f(d.pap0.x * q.x + d.pap0.z * q.y, d.pap0.y * q.x + d.pap0.w * q.y) - d.pap1.xy;
      s = bilinear(srcT, u, vec4f(vec2f(0.0), d.srcO.zw), false) * d.opacity;
      s = vec4f(s.rgb * mix(vec3f(1.0), d.inv0.rgb, d.inv0.a), s.a);
      s = vec4f(mix(s.rgb, d.color.rgb * s.a, d.color.a), s.a);
    }
    case 3u: {
      let mark = markAt(d, pix);
      *cov = mark.a;
      if (d.pap2.w > 0.0) { *cov = mediaCoverage(d, pix, mark); }
      s = paint(d, pix);
    }
    case 7u: { *cov = rectCover(d, pix); s = paint(d, pix); }
    case 4u: { *cov = 1.0; s = markAt(d, pix); }
    default: { *cov = bilinear(auxT, mapped(d, pix), vec4f(d.covA.xy, d.covO.zw), false).r; s = paint(d, pix); }
  }
  // A lit group's material layer (R8): the material in place of the color, with the paint's alpha.
  if (d.mat.w > 0) { s = vec4f(d.mat.rgb * s.a, s.a); }
  if (d.pap2.w == 0.0 && d.pap1.w > 0) {
    let q = vec2i(floor(mapped(d, pix)));
    *cov = *cov * (1.0 - d.pap1.w * paperAt(vec3f(d.pap1.z, d.pap2.xy), d.seed, d.pwidth, q));
  }
  *cov = *cov * d.pap2.z;
  ${peaks ? PEAK_WRITE : ""}
  // Single paints fade after measurement. Layers already took opacity above.
  if (d.src != 1u && d.src != 2u && d.src != 6u) { *cov = *cov * d.opacity; }
  if (d.clipO.z > 0) { *cov = *cov * clipAt(d, pix); }
  return s;
}
fn pixOf(d: Draw, pos: vec4f) -> vec2f { return floor(pos.xy) + d.tgt.xy; }
// A clip's coverage at device pixel p: its box is clipO, packed at clipA.xy on the clip page bound as clipT; outside the box, none.
fn clipAt(d: Draw, p: vec2f) -> f32 {
  let q = p - d.clipO.xy;
  if (q.x < 0 || q.y < 0 || q.x >= d.clipO.z || q.y >= d.clipO.w) { return 0.0; }
  return textureLoad(clipT, vec2i(q + d.clipA.xy), 0).r;
}
@fragment fn fsFixed(i: VOut) -> @location(0) vec4f {
  let d = draws[i.id]; var cov: f32; let s = source(d, pixOf(d, i.pos), &cov);
  return s * cov;
}
${COMPOSE_WGSL}
${PAPER_WGSL}
@fragment fn fsBackdrop(i: VOut) -> @location(0) vec4f {
  let d = draws[i.id]; let pix = pixOf(d, i.pos);
  var cov: f32; let s = source(d, pix, &cov);
  let D = ld(bdT, pix, d.bdO);
  if (d.pap2.w == ${NIB.marker}.0 && d.mode == 1u && cov > 0.0) {
    return markerBlend(D, s, cov, markAt(d, pix).r);
  }
  return mix(D, blend(d.mode, s, D), cov);
}
`;
}

export const DRAW_WGSL = drawWgsl(false);
