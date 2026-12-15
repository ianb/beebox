// A paint body's fragment (plan:dapple-oil-paint-effects): shader-mark.ts `runFs` calls
// `paintFs` for a bristle strip whose medium (float 21) is above 0. Every oil strip
// shades the same height field over (o, t), the position across the stroke (−1..1 of its half
// width) and along it (arc length in stroke widths), so overlapping strips agree. The height is
// displaced paint: a low trough, a raised bead along each edge, irregular grooves and hairlines,
// strand ridges, grain and a loaded start, every term sized as a share of the stroke's width. It
// is lit by a fixed light from the upper left, with a highlight on the crests only, averaged over
// four rotated-grid subsamples. Acrylic gets only a slight sheen. Gouache stays flat.
// The color first takes a faint tone field and, with a pickup color, the color under the start,
// dragged along the bristle lanes. Our own model, after IMPaSTo's displaced paint (Baxter, Wendt,
// Lin, NPAR 2004); no code is copied from aibrush.

/** The fragment's WGSL; it reads shader-mark.ts's `RunOut`. */
export const PAINT_WGSL = /* wgsl */ `
fn ih(x: u32) -> u32 { var v = x * 747796405u + 2891336453u; v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u; return (v >> 22u) ^ v; }
// A hash of a lattice point in [0, 1).
fn h2(x: i32, y: i32, sd: u32) -> f32 { return f32(ih(bitcast<u32>(x) ^ ih(bitcast<u32>(y) ^ ih(sd))) >> 8u) / 16777216.0; }
fn vn2(p: vec2f, sd: u32) -> f32 {
  let i = floor(p); let f = p - i; let w = f * f * (3.0 - 2.0 * f);
  let x = i32(i.x); let y = i32(i.y);
  return mix(mix(h2(x, y, sd), h2(x + 1, y, sd), w.x), mix(h2(x, y + 1, sd), h2(x + 1, y + 1, sd), w.x), w.y);
}
// 2-D value noise and its gradient: (value in [0, 1], d/dx, d/dy).
fn vn2d(p: vec2f, sd: u32) -> vec3f {
  let i = floor(p); let f = p - i;
  let w = f * f * (3.0 - 2.0 * f); let dw = 6.0 * f * (1.0 - f);
  let x = i32(i.x); let y = i32(i.y);
  let a = h2(x, y, sd); let b = h2(x + 1, y, sd); let c = h2(x, y + 1, sd); let d = h2(x + 1, y + 1, sd);
  let k = a - b - c + d;
  return vec3f(a + (b - a) * w.x + (c - a) * w.y + k * w.x * w.y, dw.x * ((b - a) + k * w.y), dw.y * ((c - a) + k * w.x));
}
// The fade of a term of wavelength lam given the pixel footprint fp: 1 at 1.6 px or more, 0 under 0.7 px.
fn lod(lam: f32, fp: f32) -> f32 { return smoothstep(0.7, 1.6, lam / max(fp, 1e-5)); }
// The derivative of smoothstep(e0, e1, x) by x.
fn dsmooth(e0: f32, e1: f32, x: f32) -> f32 {
  let f = (x - e0) / (e1 - e0);
  return select(0.0, 6.0 * f * (1.0 - f) / (e1 - e0), f > 0.0 && f < 1.0);
}
// Height (device px) and its gradient by o and t, the crest mask and the cavity: W half width and F full
// width (device px), p pressure, fo and ft the pixel footprint in o and t, rim the medium's rim factor.
struct HS { h: f32, ho: f32, ht: f32, crest: f32, cav: f32 };
struct Where { o: f32, t: f32, W: f32, F: f32, p: f32, fo: f32, ft: f32, rim: f32 };
fn strokeH(q: Where, sd: u32) -> HS {
  let o = q.o; let t = q.t; let W = q.W; let F = q.F;
  let ao = abs(o); let sg = select(-1.0, 1.0, o >= 0.0);
  var r: HS;
  // The pressed trough, falling off at the edge.
  let hc = 0.035 * W;
  r.h = hc * (1.0 - smoothstep(0.9, 1.1, ao)); r.ho = -hc * sg * dsmooth(0.9, 1.1, ao);
  // A bead along each edge: a wandering center near |o| 0.87, an amplitude that swells and thins along the
  // stroke, a steep outer face and a long inner slope; about 8% of the half width, never under about a pixel.
  let side = select(0.0, 5.0, o >= 0.0);
  let nc = vn2d(vec2f(side, t / 0.8), sd + 11u);
  let na = vn2d(vec2f(side + 2.0, t / 0.5), sd + 12u);
  let Ab = 0.10 * W * (0.45 + 0.9 * na.x) * (0.55 + 0.45 * q.p);
  let dAb = 0.10 * W * 0.9 * na.z / 0.5 * (0.55 + 0.45 * q.p);
  let ob = 0.87 + 0.08 * (nc.x - 0.5);
  let dob = 0.08 * nc.z / 0.8;
  let sb = max(0.08, 0.9 / W) * q.rim;
  let sz = select(1.7 * sb, 0.75 * sb, ao > ob);
  let z = (ao - ob) / sz;
  let g = exp(-z * z);
  r.h += Ab * g; r.ho += Ab * g * (-2.0 * z / sz) * sg; r.ht += dAb * g + Ab * g * (2.0 * z / sz) * dob;
  r.crest = exp(-z * z / 1.2) * smoothstep(0.3, 0.6, na.x);
  // Strand ridges: broad bumps across, drawn out along the stroke.
  let nf = 1.0 + F / 7.0;
  let ns = max(1.5, nf * 0.6);
  let sn = vn2d(vec2f((o + 1.0) * 0.5 * ns, t / 1.1), sd);
  let As = 0.05 * (2.0 * W / ns) * lod(2.0 / ns, q.fo);
  r.h += As * sn.x; r.ho += As * sn.y * 0.5 * ns; r.ht += As * sn.z / 1.1;
  r.crest = max(r.crest, smoothstep(0.75, 0.95, sn.x) * 0.4);
  // Grooves, about 1 + F/7 across: unevenly spaced (a monotone warp), each its own width and depth (some nearly
  // absent, a few deep), wandering sideways, starting and stopping along the stroke; deeper in the pressed middle.
  let wv = vn2d(vec2f(17.0, t / 0.9), sd + 13u);
  let ww = vn2d(vec2f((o + 1.0) * nf * 0.3, t / 2.5), sd + 14u);
  let dxo = 0.5 * nf + ww.y * nf * 0.3;
  let x = (o + 1.0) * 0.5 * nf + 0.35 * (wv.x - 0.5) + (ww.x - 0.5);
  let k = floor(x + 0.5);
  let fw = 0.16 + 0.3 * h2(i32(k), 92, sd + 5u);
  let d = (x - k) / fw;
  let on = vn2d(vec2f(k * 3.7, t / 0.6), sd + 1u);
  let kd = h2(i32(k), 91, sd + 5u);
  let deep = select(select(0.25 + 0.6 * kd, 1.6, kd > 0.88), 0.08, kd < 0.3);
  let onv = 0.05 + 0.95 * smoothstep(0.1, 0.45, on.x);
  let donv = 0.95 * dsmooth(0.1, 0.45, on.x) * on.z / 0.6;
  let mid = 1.0 - 0.6 * smoothstep(0.55, 0.95, ao);
  // Small marks keep their rims but show only faint grooves, as small dabs of real paint do.
  let Af = 0.08 * (2.0 * W / nf) * mid * (0.45 + 0.55 * smoothstep(10.0, 28.0, F)) * lod(4.0 * fw / nf, q.fo);
  let gf = exp(-d * d);
  r.h -= Af * deep * onv * gf;
  r.ho -= Af * deep * onv * gf * (-2.0 * d / fw) * dxo;
  r.ht -= Af * deep * (donv * gf + onv * gf * (-2.0 * d / fw) * 0.35 * wv.z / 0.9);
  r.cav = deep * onv * gf * mid;
  // Fine hairlines, about 2.7 times as many, each its own depth, many absent; they fade on small marks.
  let nh = nf * 2.7;
  let xh = (o + 1.0) * 0.5 * nh + 0.5 * (wv.x - 0.5) + 2.7 * (ww.x - 0.5);
  let dh = (xh - floor(xh + 0.5)) / 0.3;
  let gh = exp(-dh * dh) * smoothstep(0.35, 0.9, h2(i32(floor(xh + 0.5)), 93, sd + 6u)) * 1.4;
  let Ah = 0.04 * (2.0 * W / nh) * lod(1.2 / nh, q.fo) * (1.0 - smoothstep(0.8, 1.0, ao));
  r.h -= Ah * gh; r.ho -= Ah * gh * (-2.0 * dh / 0.3) * 0.5 * nh;
  // The loaded start: a blob that settles over about a third of a width.
  let bl = 0.12 * W * exp(-max(t, 0.0) / 0.35);
  r.h += bl * (1.0 - ao * ao); r.ho += bl * (-2.0 * o); r.ht += -bl / 0.35 * (1.0 - ao * ao);
  // Grain at a twelfth of the width, drawn out along the stroke.
  let gn = vn2d(vec2f((o + 1.0) * 6.0, t * 2.0), sd + 3u);
  let Ag = 0.3 * (W / 6.0) * lod(2.0 / 12.0, q.fo) * lod(0.5, q.ft);
  r.h += Ag * gn.x; r.ho += Ag * gn.y * 6.0; r.ht += Ag * gn.z * 2.0;
  return r;
}
// Paint color base lit with height gradient g (per page px), crest and cavity, for medium m (relief, rim, highlight).
fn shadePaint(base: vec3f, hs: HS, g: vec2f, m: vec3f) -> vec3f {
  let N = normalize(vec3f(-g * m.x, 1.0));
  let L = normalize(vec3f(-0.5, -0.6, 0.62));
  let Hv = normalize(L + vec3f(0.0, 0.0, 1.0));
  let spec = pow(max(dot(N, Hv), 0.0), 48.0) * m.z * hs.crest * m.x;
  let occ = 1.0 - 0.12 * hs.cav * m.x;
  return clamp(base * max(0.15, mix(1.0, dot(N, L) / L.z, 0.7)) * occ + vec3f(spec), vec3f(0.0), vec3f(1.0));
}
// How much of the picked-up color shows at (o, t), 0..1: strong at the start, dragged out in streaks along
// the bristle lanes (each lane its own length, 0.45-2.15 widths), a little more at the edges.
fn pickupMask(o: f32, t: f32, F: f32, sd: u32) -> f32 {
  let x = (o + 1.0) * 0.5 * max(3.0, F / 2.5);
  let len = 0.45 + 1.7 * h2(i32(floor(x)), 37, sd + 21u);
  let tj = t + 0.35 * (vn2(vec2f(x * 0.8, t * 1.5), sd + 22u) - 0.5);
  let along = 1.0 - smoothstep(0.15 * len, len, tj);
  let streak = smoothstep(0.3, 0.7, vn2(vec2f(x * 1.4, t / 1.6), sd + 23u));
  return clamp(along * (0.3 + 0.7 * streak) * (0.65 + 0.35 * smoothstep(0.55, 0.95, abs(o))), 0.0, 1.0);
}
// A paint-body strip's pixel: u its signed distance across the strip, o its position across the stroke,
// go and gt the screen derivatives of o and t (taken by runFs in uniform control flow).
fn paintFs(i: RunOut, u: f32, o: f32, d: mat2x2f) -> vec4f {
  let go = d[0]; let gt = d[1];
  // Coverage across the strip's tapered width, times the film's opacity and the fade at a run's ends.
  let hw = i.ph.z * clamp(i.iw.x, 0.0, 1.0);
  let cov = max(0.0, min(u + 0.5, hw) - max(u - 0.5, -hw));
  var a = i.c.w * cov * smoothstep(0.04, 0.55, i.iv.w) * clamp(i.iw.y + 0.5, 0.0, 1.0);
  let W = max(i.iv.y, 0.5); let F = max(i.iw.z, 1.0); let t = i.iv.z;
  let sd = u32(i.ph.w);
  let tone = 0.1 * (vn2(vec2f((o + 1.0) * 0.5 * clamp(floor(F / 4.0), 2.0, max(i.iw.w, 2.0)), t / 1.6), sd + 7u) - 0.5);
  var base = clamp(i.c.rgb * (1.0 + tone), vec3f(0.0), vec3f(1.0));
  if (i.uc.z > 0.0) {
    let c = u32(i.uc.w);
    let under = vec3f(f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0;
    base = mix(base, under, clamp(1.4 * i.uc.z * pickupMask(o, t, F, sd), 0.0, 0.85));
  }
  if (i.uc.y >= 2.0) {
    let acrylic = i.uc.y == 2.0;
    let lanes = 1.85 * i.iw.w;
    let cross = (o + 1.0) * 0.5;
    let drag = vn2(vec2f(cross * lanes, 0.0), sd + 31u);
    let detail = lod(2.0 / lanes, length(go));
    let edge = select(0.0, 0.63, acrylic) * i.lift;
    if (edge > 0.0) {
      let streak = smoothstep(edge - 0.10, edge + 0.10, drag);
      a *= mix(1.0, streak, detail * smoothstep(0.0, 0.5, i.lift));
    }
    if (i.uc.z == 0.0) { base = i.c.rgb; }
    if (acrylic) {
      // Level body, fine parallel drag and a low satin lip at the edge.
      // No oil trough, grooves, height noise or loaded-start bulge.
      let z = (abs(o) - 0.91) / max(0.069, 1.0 / W);
      let bead = exp(-z * z);
      let slope = -2.0 * z * bead * sign(o);
      let relief = 0.21 * (1.0 - i.lift);
      let grad = go * slope * relief / max(length(go), 0.0001);
      base *= 1.0 + 0.072 * (drag - 0.5) * detail;
      base = shadePaint(base, HS(0.0, 0.0, 0.0, bead, 0.0), grad, vec3f(1.0, 1.0, 0.18));
      base += vec3f(0.024 * bead * (1.0 - i.lift));
    }
    return vec4f(clamp(base, vec3f(0.0), vec3f(1.0)) * a, a);
  }
  // Oil relief, rim width and crest highlight.
  var m = vec3f(1.0, 1.0, 0.8);
  let p = clamp((2.0 * W / F - 0.35) / 0.65, 0.0, 1.0);
  let fo = length(go); let ft = length(gt);
  if (i.lift > 0.0) {
    // Thin paint has less relief, including its specular crest.
    m.x *= 1.0 - 0.85 * i.lift;
    // Shared coordinates keep neighboring strips from filling each
    // other's gaps. Filter the lanes when too fine to resolve.
    let lanes = 2.6 * i.iw.w;
    let track = vn2(vec2f((o + 1.0) * 0.5 * lanes, t / 1.3), sd + 31u);
    let edge = 0.7 * i.lift;
    let streak = smoothstep(edge - 0.14, edge + 0.14, track);
    a *= mix(1.0 - edge, streak, lod(2.0 / lanes, fo) * smoothstep(0.0, 0.35, i.lift));
  }
  var offs = array(vec2f(0.125, 0.375), vec2f(-0.375, 0.125), vec2f(0.375, -0.125), vec2f(-0.125, -0.375));
  var rgb = vec3f(0.0);
  for (var k = 0; k < 4; k++) {
    let dq = offs[k];
    let hs = strokeH(Where(o + dot(go, dq), t + dot(gt, dq), W, F, p, fo, ft, m.y), sd);
    rgb += shadePaint(base, hs, hs.ho * go + hs.ht * gt, m);
  }
  return vec4f(rgb * 0.25 * a, a);
}
`;
