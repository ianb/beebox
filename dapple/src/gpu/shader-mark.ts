// The mark atlas takes maximum coverage for pencil, chalk, wash and
// untinted dry bristles. Other dabs and strips build up with source-over.
// Dabs are instanced quads with an analytic hard or soft tip; bristle runs are mitered
// strips whose coverage across the run is the exact box-filtered width. A
// fragment outside its slot is discarded, so a mark cut to what can be seen
// never spills into a neighbor. Tips and distances are computed in the mark's
// own pixels (the fragment's page pixel less the slot corner), so a mark looks
// the same wherever it is packed. Ink capsules (dapple-gpu-brushes.subplan.md,
// "Ink: capsule geometry") are drawn by their own pipeline with a \`max\` blend:
// each pixel keeps the largest coverage of any capsule over it, whatever the
// order. Marker also counts visits in red for the dye at crossings.
import { NIB } from "../core/brush/presets.js";
import { PAINT_WGSL } from "./shader-paint.js";

export const MARK_WGSL = /* wgsl */ `
${PAINT_WGSL}
struct U { size: vec4f };
@group(0) @binding(0) var<uniform> u: U;
fn ndc(p: vec2f) -> vec4f { return vec4f(p.x / u.size.x * 2.0 - 1.0, 1.0 - p.y / u.size.y * 2.0, 0.0, 1.0); }
fn inSlot(p: vec2f, s: vec4f) -> bool { return p.x >= s.x && p.y >= s.y && p.x < s.z && p.y < s.w; }
// The pixel center in the mark's own pixels: page pixel less the slot corner, in integers,
// so no compiler reassociation can mix the slot into the arithmetic that follows.
fn local(pos: vec2f, s: vec4f) -> vec2f { return vec2f(vec2i(floor(pos)) - vec2i(s.xy)) + 0.5; }

struct DabOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) c: vec4f,
  @location(1) @interpolate(flat) k: vec4f,
  @location(2) @interpolate(flat) slot: vec4f,
};
// c: x, y (in the mark's pixels), radius, alpha. k: soft, r, g, b. slot: its rectangle on the page.
@vertex fn dabVs(@builtin(vertex_index) vi: u32, @location(0) c: vec4f, @location(1) k: vec4f, @location(2) slot: vec4f) -> DabOut {
  var corners = array(vec2f(-1,-1), vec2f(1,-1), vec2f(-1,1), vec2f(-1,1), vec2f(1,-1), vec2f(1,1));
  var o: DabOut;
  o.pos = ndc(c.xy + slot.xy + corners[vi] * (c.z + 1.0)); o.c = c; o.k = k; o.slot = slot;
  return o;
}
@fragment fn dabFs(i: DabOut) -> @location(0) vec4f {
  if (!inSlot(i.pos.xy, i.slot)) { discard; }
  let d = distance(local(i.pos.xy, i.slot), i.c.xy);
  let r = i.c.z;
  if (i.k.x == ${NIB.wash}.0) {
    // Max coverage keeps the tint even through turns and crossings.
    let cov = smoothstep(0.0, 0.65, 1.0 - d / max(r, 0.001)) * i.c.w;
    return vec4f(0.0, 0.0, 0.0, cov);
  }
  if (i.k.x >= ${NIB.pencil}.0) {
    let v = local(i.pos.xy, i.slot) - i.c.xy;
    let u = dot(v, i.k.zw);
    var inset = r - d;
    var deposit = i.k.y;
    var softness = 0.5;
    if (i.k.x == ${NIB.chalk}.0) {
      // Chalk's narrow face and pressure grooves.
      let along = abs(dot(v, vec2f(i.k.w, -i.k.z)));
      let face = 0.19;
      let h = vec2f(abs(u), along) - r * (vec2f(sqrt(1.0 - face * face), face) - 0.10);
      inset = 0.10 * r - length(max(h, vec2f(0.0))) - min(max(h.x, h.y), 0.0);
      let groove = vn2(vec2f(u * 6.0 / max(r, 1.0), 0.0), 84u);
      deposit = clamp(deposit + 0.38 * (groove - 0.55), 0.0, 1.0);
    } else {
      // Register very fine lines to the local normal. Widen the feather
      // inward on the side of the lead, staying within the dab quad.
      let sheen = vn2(vec2f(0.86 * u, 0.0), 92u);
      deposit *= 1.0 - 0.085 * sheen;
      if (i.k.x == 2.5) { softness += 0.19 * r; }
    }
    let cov = smoothstep(-0.5, softness, inset) * i.c.w;
    return vec4f(deposit * cov, 0.0, 0.0, cov);
  }
  var cov: f32;
  if (i.k.x > 0.5) { cov = clamp(1.0 - d / r, 0.0, 1.0); }
  else { cov = clamp(r - d + 0.5, 0.0, 1.0) * min(1.0, 3.14159265 * r * r); }
  let a = i.c.w * cov;
  return vec4f(i.k.yzw * a, a);
}

struct RunOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) ph: vec4f,
  @location(1) @interpolate(flat) c: vec4f,
  @location(2) @interpolate(flat) slot: vec4f,
  @location(3) @interpolate(flat) ab: vec4f,
  @location(4) @interpolate(flat) cu: vec4f,
  @location(5) @interpolate(flat) uc: vec4f,
  @location(6) iv: vec4f,
  @location(7) iw: vec4f,
  @location(8) lift: f32,
};
// ph: the vertex on the page, and the run's half width. c: r, g, b, alpha. ab, cu.xy: the
// triangle's corners in the mark's pixels; cu.zw, uc.x: their signed distances across. A paint
// body's ph.w, uc.yzw, iv and iw: shader-bristle.ts \`RUN_FLOATS\` lists them; zeros for bristle lines.
@vertex fn runVs(@location(0) ph: vec4f, @location(1) c: vec4f, @location(2) slot: vec4f, @location(3) ab: vec4f, @location(4) cu: vec4f, @location(5) uc: vec4f, @location(6) iv: vec4f, @location(7) iw: vec4f) -> RunOut {
  var o: RunOut; o.pos = ndc(ph.xy); o.ph = ph; o.c = c; o.slot = slot; o.ab = ab; o.cu = cu; o.uc = uc; o.iv = iv; o.iw = iw;
  // Decode the negative end distance before interpolation. Lift already fades the tip.
  o.lift = max(0.0, -iw.y);
  if (iw.y < 0.0) { o.iw.y = 0.5; }
  return o;
}
fn cross2(a: vec2f, b: vec2f) -> f32 { return a.x * b.y - a.y * b.x; }
@fragment fn runFs(i: RunOut) -> @location(0) vec4f {
  // The signed distance across at this pixel: the triangle's affine u, from the mark's own pixels.
  let q = local(i.pos.xy, i.slot);
  let pa = i.ab.xy; let pb = i.ab.zw; let pc = i.cu.xy;
  let area = cross2(pb - pa, pc - pa);
  let sa = select(area, 1.0, abs(area) < 1e-12);
  let la = cross2(pb - q, pc - q) / sa; let lb = cross2(pc - q, pa - q) / sa;
  let u = la * i.cu.z + lb * i.cu.w + (1.0 - la - lb) * i.uc.x;
  // A paint body's position across the stroke, and the screen derivatives of it and of t, taken
  // before any discard so they are in uniform control flow.
  let o = i.iv.x - u / max(i.iv.y, 0.5);
  let d = mat2x2f(vec2f(dpdx(o), dpdy(o)), vec2f(dpdx(i.iv.z), dpdy(i.iv.z)));
  if (!inSlot(i.pos.xy, i.slot) || abs(area) < 1e-12) { discard; }
  if (i.uc.y > 0.0) { return paintFs(i, u, o, d); }
  let hw = i.ph.z * select(1.0, i.iw.x, i.iv.w > 0.5);
  let cov = max(0.0, min(u + 0.5, hw) - max(u - 0.5, -hw));
  let a = i.c.w * cov;
  return vec4f(i.c.rgb * a, a);
}

struct CapOut {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) ab: vec4f,
  @location(1) @interpolate(flat) r: vec2f,
  @location(2) @interpolate(flat) slot: vec4f,
  @location(3) @interpolate(flat) fade: vec2f,
};
// c: a.x, a.y, ra, b.x; d: b.y, rb, fa, fb (the ends in the mark's pixels, their radii and fades). The quad
// bounds both end discs grown by one pixel; a capsule of radius 0 collapses to nothing.
@vertex fn capVs(@builtin(vertex_index) vi: u32, @location(0) c: vec4f, @location(1) d: vec4f, @location(2) slot: vec4f) -> CapOut {
  var corners = array(vec2f(0,0), vec2f(1,0), vec2f(0,1), vec2f(0,1), vec2f(1,0), vec2f(1,1));
  let a = c.xy; let b = vec2f(c.w, d.x);
  let lo = min(a - c.z, b - d.y) - 1.0;
  let hi = max(a + c.z, b + d.y) + 1.0;
  var o: CapOut;
  let shown = max(c.z, d.y) > 0.0;
  o.pos = ndc(select(slot.xy, lo + (hi - lo) * corners[vi] + slot.xy, shown));
  o.ab = vec4f(a, b); o.r = vec2f(c.z, d.y); o.slot = slot; o.fade = d.zw;
  return o;
}
fn boxInset(p: vec2f, extent: vec2f) -> f32 {
  let q = abs(p) - extent;
  return -length(max(q, vec2f(0.0))) - min(max(q.x, q.y), 0.0);
}
// The capsule rule: the unsigned distance d from the axis segment, the radius r interpolated
// along it (the larger end disc alone when one holds the other, or the segment has no length),
// and the length of the pixel's span [d - 0.5, d + 0.5] inside [-r, r], times one minus the fade
// there (interpolated as the radius is; the larger disc's own).
@fragment fn capFs(i: CapOut) -> @location(0) vec4f {
  if (!inSlot(i.pos.xy, i.slot)) { discard; }
  let q = local(i.pos.xy, i.slot);
  let a = i.ab.xy; let b = i.ab.zw; let ra = i.r.x; let rb = i.r.y;
  let e = b - a;
  let l2 = dot(e, e);
  var d: f32;
  var r: f32;
  var f: f32;
  if (l2 == 0.0 || abs(rb - ra) >= sqrt(l2)) {
    let big = ra >= rb;
    d = distance(q, select(b, a, big));
    r = select(rb, ra, big);
    f = select(i.fade.y, i.fade.x, big);
  } else {
    let t = clamp(dot(q - a, e) / l2, 0.0, 1.0);
    d = distance(q, a + e * t);
    r = ra + t * (rb - ra);
    f = mix(i.fade.x, i.fade.y, t);
  }
  if (i.fade.x < 0.0) {
    // Sweep a 3:1 chisel at 38 degrees. Inset the box, then round
    // the sweep by 14% of the short side, preserving both dimensions.
    let x = vec2f(0.78801, -0.61566);
    let y = vec2f(-x.y, x.x);
    let radius = 0.14 * 0.63 * r;
    let extent = vec2f(0.945, 0.315) * r - radius;
    let start = vec2f(dot(q - a, x), dot(q - a, y));
    let delta = vec2f(dot(e, x), dot(e, y));
    let initial = radius + boxInset(start, extent);
    var inset = initial;
    if (l2 > 0.0001) {
      // The swept box has two extra faces parallel to the stroke.
      // Outside it, measure to the nearer end box or the facing side.
      let bounds = extent + 0.5 * abs(delta) - abs(start - 0.5 * delta);
      let normal = vec2f(-delta.y, delta.x) / sqrt(l2);
      let across = dot(start, normal);
      let inside = min(min(bounds.x, bounds.y), dot(extent, abs(normal)) - abs(across));
      inset = radius + inside;
      if (inside < 0.0) {
        let corner = extent * sign(normal) * select(-1.0, 1.0, across >= 0.0);
        let v = start - corner;
        let side = length(v - delta * clamp(dot(v, delta) / l2, 0.0, 1.0));
        inset = max(initial, radius + max(boxInset(start - delta, extent), -side));
      }
    }
    let cov = clamp(inset + 0.5, 0.0, 1.0);
    let priorCov = select(clamp(initial + 0.5, 0.0, 1.0), 0.0, i.fade.x == -2.0);
    // Add in red (85 codes per visit), max in alpha. Contiguous samples
    // telescope if we quantize the endpoints before subtracting. Two
    // half entries would otherwise round independently in rgba8.
    let codes = max(0.0, round(85.0 * cov) - round(85.0 * priorCov));
    return vec4f(codes / 255.0, 0.0, 0.0, cov * i.fade.y);
  }
  let cov = max(0.0, min(d + 0.5, r) - max(d - 0.5, -r));
  return vec4f(0.0, 0.0, 0.0, cov * (1.0 - f));
}
`;
