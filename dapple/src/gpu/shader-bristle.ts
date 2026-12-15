// The `bristles` entry of shader-brush.ts's instances module (dapple-gpu-brushes.subplan.md,
// chunk 7): one thread per unit, a contour and one of its bristles, walking the
// contour's samples and writing each run as a mitered strip; a port of the CPU
// expansion's `paintBristle` and the mark atlas's `runStrip`, both deleted in
// chunk 9 (test/fixtures/brush-golden/ holds their numbers). It uses that module's prelude
// (the uniform, records, hash), its samples (binding 2) and output (binding 3),
// `placed`'s stroke-record readers and `shiftColor`; its units are binding 1.
import { TRACKS } from "./shader-tracks.js";
import { OIL_WGSL } from "./shader-tail.js";

/**
 * Floats per bristle run vertex (mark-atlas.ts's run layout), and the vertices per sample segment of one bristle (two triangles).
 * Floats 0-20 as written by `emitRun`; a paint body (plan:dapple-oil-paint-effects) also writes 3 its seed (low 24 bits),
 * 21 its medium, 22 its pickup amount, 23 its under color, and per corner 24-27 the drifted offset, the half width (device
 * px), t (arc length in stroke widths), the film, and 28-31 the width taper, the end distance (device px) or negative lift,
 * the stroke width (device px), the bristle count. Dry bristles use 27 and 28 for contact; shader-mark.ts `runFs` reads them.
 */
export const RUN_FLOATS = 32;
export const RUN_VERTICES = 6;
/** u32 words per bristle unit (one thread of `bristles`): its contour in the input, its bristle, its first vertex in the frame. */
export const UNIT_WORDS = 4;

/**
 * Threads per workgroup of `bristles`. A frame has few bristles (the Stage 3
 * stress frame 882), each a long sequential walk, so small workgroups
 * spread them over more of the GPU's cores: on this Mac the stress frame's
 * brush pass took 2.7 ms at 64 and 0.85 ms at 4. A batch holds at most
 * `limit / (6 × RUN_FLOATS × 4)` units (116,508 at 64 MiB), within 65,535
 * workgroups of 4.
 */
export const BRISTLES_WORKGROUP = 4;

/** The entry's WGSL. */
export const BRISTLES_WGSL = /* wgsl */ `
// The \`bristles\` entry: one thread per unit (a contour and one of its bristles): the bristle
// (offset, strength, thickness, where it runs dry), its points along the samples, runs broken
// where the level changes (the boundary point shared, with the earlier run's level), each run of
// two or more points and a level above 0 stroked at its average width, as a mitered strip.
// Segment j of the contour's samples is written as run vertices 6j to 6j + 5 of the unit's
// range; a segment in a run that is not drawn is all zeros.
@group(0) @binding(1) var<storage, read> units: array<vec4u>;
const LEVELS = 5.0;
const DRIFT = 0.12;
fn smooth01(e0: f32, e1: f32, x: f32) -> f32 {
  let f = min(1.0, max(0.0, (x - e0) / (e1 - e0)));
  return f * f * (3.0 - 2.0 * f);
}
// Smooth 1-D value noise in [-1, 1] at x ≥ 0 on \`ch\`, no wrap.
fn noiseCh(seed: u32, ch: u32, x: f32) -> f32 {
  let i = floor(x);
  let f = x - i;
  let a = rand1(seed, ch, u32(i));
  let b = rand1(seed, ch, u32(i) + 1u);
  let k = f * f * (3.0 - 2.0 * f);
  return (a + (b - a) * k) * 2.0 - 1.0;
}
// A paint body (record word 16 above 0): one opaque film of bristles, plan:dapple-oil-paint-effects.
fn isPaint(st: u32) -> bool { return sf(st, 16u) > 0.0; }
// Sideways drift as a share of the half width: a paint body's bristles drift with their strand of four, outer ones more.
fn driftAt(w: Walk, s: f32) -> f32 {
  if (continuousTrack(w.st)) { return trackDrift(w, s); }
  if (!isPaint(w.st)) { return DRIFT * noiseCh(w.seed, 60u + w.b, s / 45.0); }
  let L = max(12.0, w.width * 1.5);
  let outer = smooth01(0.6, 0.95, abs(w.br.offset));
  return 0.07 * noiseCh(w.seed, 200u + w.b / 4u, s / L) + (0.025 + 0.05 * outer) * noiseCh(w.seed, 280u + w.b, s / max(5.0, L * 0.35));
}
// offset, strength, thickness, dryAt (lines) or where the paint runs out (paint), and a paint body's start and end (arc length).
struct Bristle { offset: f32, strength: f32, thickness: f32, dryAt: f32, start: f32, end: f32 };
// A bristle point: its position mapped by the stroke's linear part (relative to the contour's
// origin; the contour's offset is added when written), its level, and its width (brush space).
struct BPoint { p: vec2f, level: f32, width: f32 };
struct Walk {
  st: u32, s0: u32, seed: u32, b: u32, width: f32, br: Bristle, n: u32,
  // Oil: last sample before lift (n - 1 without lift), first bridged cut (n without one),
  // and the ratio of the strip's width at lift to its loaded width.
  lift: u32, cut: u32, tailScale: f32,
};
// Where a unit writes: its first vertex in this batch's output, the contour's offset, the brush flow.
struct RunAt { vo: u32, off: vec2f, flow: f32 };
// A paint body's film at arc length s, pressure p: full at the start, thinning as the paint runs out
// (with slow noise), less under a light hand, and to nothing over the last stretch before the bristle
// lifts. Above about 0.5 it is opaque.
fn film(w: Walk, s: f32, p: f32) -> f32 {
  if (continuousTrack(w.st)) { return levelFilm(w, s, p); }
  var f = 1.6 * (1.0 - s / w.br.dryAt) + 0.15 * noiseCh(w.seed, 360u + w.b, s / max(4.0, 0.6 * w.width));
  let reach = abs(w.br.offset) * 0.7;
  f *= smooth01(reach - 0.2, reach + 0.1, p) * (0.6 + 0.4 * p);
  f *= smooth01(0.0, max(2.0, 0.18 * min(w.width, w.br.end)), w.br.end - s);
  return max(f, 0.0);
}
// A paint body's alpha: on, or off in streaks where the film runs thin (slow noise and 4-unit cells), and off outside [start, end].
fn paintOn(w: Walk, c: Sample) -> f32 {
  let n = 0.5 + 0.5 * noiseCh(w.seed, 440u + w.b, c.s / 7.0);
  let r = rand1(w.seed, 30u + w.b, u32(floor(c.s / 4.0)));
  let thin = film(w, c.s, c.p) < 0.1 + 0.32 * (0.65 * n + 0.35 * r);
  return select(1.0, 0.0, thin || c.s < w.br.start || c.s > w.br.end);
}
// A paint body swells a little where it touches down: the loaded start.
fn swellAt(w: Walk, s: f32) -> f32 { if (continuousTrack(w.st)) { return 1.0; } return 1.0 + 0.12 * exp(-max(s - w.br.start, 0.0) / (0.3 * w.width)); }
fn bpoint(w: Walk, j: u32) -> BPoint {
  let c = smp[w.s0 + j];
  let paint = isPaint(w.st);
  var alpha = 0.0;
  if (continuousTrack(w.st)) {
    alpha = 1.0;
  } else if (paint) {
    alpha = paintOn(w, c);
  } else {
    let reach = abs(w.br.offset) * 0.7;
    let contact = smooth01(reach - 0.15, reach + 0.1, c.p);
    let dry = 1.0 - smooth01(w.br.dryAt * 0.7, w.br.dryAt, c.s);
    var gap = 1.0;
    if (dry < 1.0 && rand1(w.seed, 30u + w.b, u32(floor(c.s / 2.5))) > dry) { gap = 0.0; }
    let load = 0.7 + 0.3 * noiseCh(w.seed, 40u + w.b, c.s / 18.0);
    alpha = contact * dry * gap * w.br.strength * load;
  }
  let drift = driftAt(w, c.s);
  let swell = select(1.0, swellAt(w, c.s), paint);
  let spread = ((w.br.offset + drift) * w.width * (0.35 + 0.65 * c.p)) / 2.0 * swell;
  var normal = vec2f(c.nx, c.ny);
  if (paint || dryBrush(w.st)) { normal = stripNormal(w, j); }
  var q = vec2f(c.x, c.y) + normal * spread;
  // A paint-body bristle may reach past the path's ends (start < 0, end > total): its first or last
  // point moves out along the path's end direction by that much.
  if (paint && w.n > 1u && j == 0u && w.br.start < 0.0) {
    let d = vec2f(smp[w.s0 + 1u].x - c.x, smp[w.s0 + 1u].y - c.y);
    q += d / lenOr1(d) * w.br.start;
  }
  if (paint && w.n > 1u && j == w.n - 1u && w.br.end > c.s) {
    let d = vec2f(c.x - smp[w.s0 + j - 1u].x, c.y - smp[w.s0 + j - 1u].y);
    q += d / lenOr1(d) * (w.br.end - c.s);
  }
  let e = sv(w.st, 0u);
  return BPoint(vec2f(e.x * q.x + e.z * q.y, e.y * q.x + e.w * q.y), floor(alpha * LEVELS + 0.5), w.br.thickness * (0.5 + 0.5 * c.p));
}
fn lenOr1(v: vec2f) -> f32 {
  let l = length(v);
  return select(l, 1.0, l == 0.0);
}
// The strip's mitered side offset at point p, with the run's neighbors q (before) and r (after),
// \`first\` or \`last\` at a run end: the unit miter direction times its length, \`e\` from the center line.
fn miter(p: vec2f, q: vec2f, r: vec2f, ends: vec2<bool>, e: f32) -> vec2f {
  var a = p - q;
  var b = r - p;
  if (ends.x) { a = b; }
  if (ends.y) { b = a; }
  let la = lenOr1(a);
  let lb = lenOr1(b);
  let n1 = vec2f(-a.y / la, a.x / la);
  let m0 = vec2f(n1.x - b.y / lb, n1.y + b.x / lb);
  let ml = lenOr1(m0);
  let m = m0 / ml;
  let k = min(2.0, 1.0 / max(0.05, m.x * n1.x + m.y * n1.y)) * e;
  return m * k;
}
// What a paint-body strip corner at sample j carries (floats 24-31): the drifted offset, the half width
// (device px), t, the film; the width taper (thinning paint, ragged outer bristles, run ends), the end
// distance or negative lift, the stroke width (device px), the bristle count. Dry bristles store contact in iw.x.
struct Corner { iv: vec4f, iw: vec4f };

${TRACKS}${OIL_WGSL}

fn cornerAt(w: Walk, j: u32, run: vec2u) -> Corner {
  if (dryBrush(w.st)) { return lineCorner(w, j); }
  if (!isPaint(w.st)) { return Corner(vec4f(0.0), vec4f(0.0)); }
  let c = smp[w.s0 + j];
  let f = film(w, c.s, c.p);
  let px = w.width * sf(w.st, 11u);
  var taper = 0.75 + 0.25 * smooth01(0.08, 0.6, f);
  let outer = smooth01(0.6, 0.95, abs(w.br.offset));
  taper *= 1.0 - 0.45 * outer * (0.5 + 0.5 * noiseCh(w.seed, 600u + w.b, c.s / 4.0));
  if (j == run.x || j == run.y) { taper *= 0.85; }
  // Under a mirroring transform the strip's signed distance runs the other way across the stroke, so the
  // offset is mirrored too: every strip then reconstructs the same position across (runFs: o = offset − u / half).
  let e = sv(w.st, 0u);
  let flip = select(1.0, -1.0, e.x * e.w - e.z * e.y < 0.0);
  let corner = Corner(vec4f(flip * (w.br.offset + driftAt(w, c.s)) * swellAt(w, c.s), px / 2.0 * (0.35 + 0.65 * c.p), c.s / w.width, f), vec4f(taper, 0.0, px, sf(w.st, 12u)));
  if (continuousTrack(w.st)) {
    // Stay solid through the body, then narrow individual depleted tracks
    // before the last film is gone. Do not round a closed contour's seam.
    let supply = film(w, c.s, 1.0);
    var clean = corner;
    clean.iw.x = smooth01(0.0, 0.94, supply) * (0.7 + 0.3 * c.p);
    if (closedWalk(w)) { return clean; }
    return oilCorner(w, j, run, clean);
  }
  return oilCorner(w, j, run, corner);
}
fn putVertex(o: u32, v: array<f32, ${RUN_FLOATS}>) {
  var held = v;
  for (var w = 0u; w < ${RUN_FLOATS}u; w++) { dab[o + w] = held[w]; }
}
// Run [a, z] of the walk (z included), stroked at \`level\` and average width \`wavg\` (brush space),
// written at the unit's first output vertex \`vo\`.
fn emitRun(w: Walk, run: vec2u, level: f32, wavg: f32, at: RunAt) {
  let a = run.x;
  let z = run.y;
  if (z <= a) { return; }
  let vo = at.vo;
  let off = at.off;
  if (level == 0.0) {
    for (var v = vo + a * ${RUN_VERTICES}u; v < vo + z * ${RUN_VERTICES}u; v++) {
      for (var k = 0u; k < ${RUN_FLOATS}u; k++) { dab[v * ${RUN_FLOATS}u + k] = 0.0; }
    }
    return;
  }
  let hw = wavg * sf(w.st, 11u) / 2.0;
  let e = hw + 1.0;
  let slot = sv(w.st, 6u);
  let alpha = at.flow * level / LEVELS;
  let rgb = shiftedInk(w);
  let paint = isPaint(w.st);
  // Flat floats 3 and 21-23: zeros for bristle lines.
  let flat = select(vec4f(0.0), vec4f(f32(w.seed & 0xffffffu), sf(w.st, 16u), sf(w.st, 17u), sf(w.st, 24u)), paint);
  var prev = bpoint(w, a).p;
  var cur = prev;
  var next = bpoint(w, a + 1u).p;
  var side = miter(cur, prev, next, vec2<bool>(true, false), e);
  let joined = closedWalk(w);
  if (joined) { side = miter(cur, bpoint(w, z - 1u).p, next, vec2<bool>(false), e); }
  let seam = side;
  var ca = cornerAt(w, a, run);
  for (var i = a; i < z; i++) {
    var after = next;
    if (i + 2u <= z) { after = bpoint(w, i + 2u).p; }
    var side1 = miter(next, cur, after, vec2<bool>(false, i + 1u == z), e);
    if (joined && i + 1u == z) { side1 = seam; }
    let cb = cornerAt(w, i + 1u, run);
    // Each corner's distance (device px) from the run's ends, for antialiasing along the strip: exact on a
    // run's first and last segment, large elsewhere; a one-segment run is not faded. Zero for bristle lines.
    let segL = length(next - cur);
    var dA = select(99.0, 0.0, i == a);
    var dB = select(99.0, 0.0, i + 1u == z);
    if (i == a) { dB = min(dB, segL); }
    if (i + 1u == z) { dA = min(dA, segL); }
    if (z == a + 1u || joined) { dA = 99.0; dB = 99.0; }
    if (!paint) { dA = 0.0; dB = 0.0; }
    // Lift replaces the end distance at each lifted corner. runVs separates them.
    if (ca.iw.y < 0.0) { dA = ca.iw.y; }
    if (cb.iw.y < 0.0) { dB = cb.iw.y; }
    // The strip corners in the mark's own pixels: L_i, R_i, L_i+1, R_i+1.
    let l0 = cur + off + side;
    let r0 = cur + off - side;
    let l1 = next + off + side1;
    let r1 = next + off - side1;
    var tris = array(array(l0, r0, l1), array(l1, r0, r1));
    var us = array(vec3f(e, -e, e), vec3f(e, -e, -e));
    // Which corners sit at sample i + 1: triangle 0 (L_i, R_i, L_i+1), triangle 1 (L_i+1, R_i, R_i+1).
    var atB = array(vec3<bool>(false, false, true), vec3<bool>(true, false, true));
    for (var t = 0u; t < 2u; t++) {
      var tri = tris[t];
      for (var k = 0u; k < 3u; k++) {
        let pv = tri[k];
        var o = ca;
        o.iw.y = dA;
        if (atB[t][k]) { o = cb; o.iw.y = dB; }
        putVertex((vo + i * ${RUN_VERTICES}u + t * 3u + k) * ${RUN_FLOATS}u, array<f32, ${RUN_FLOATS}>(
          pv.x + slot.x, pv.y + slot.y, hw, flat.x, rgb.r, rgb.g, rgb.b, alpha, slot.x, slot.y, slot.z, slot.w,
          tri[0].x, tri[0].y, tri[1].x, tri[1].y, tri[2].x, tri[2].y, us[t].x, us[t].y, us[t].z, flat.y, flat.z, flat.w,
          o.iv.x, o.iv.y, o.iv.z, o.iv.w, o.iw.x, o.iw.y, o.iw.z, o.iw.w));
      }
    }
    prev = cur;
    cur = next;
    next = after;
    side = side1;
    ca = cb;
  }
}
// The bristle's color: black coverage, or (jittered) its own color: the paint shifted by bristle b's hue and light.
fn shiftedInk(w: Walk) -> vec3f {
  if (sf(w.st, 23u) <= 0.5) { return vec3f(0.0); }
  let hue = sf(w.st, 18u) * (2.0 * rand1(w.seed, 13u, w.b) - 1.0);
  let light = sf(w.st, 19u) * (2.0 * rand1(w.seed, 14u, w.b) - 1.0);
  return shiftColor(vec3f(sf(w.st, 20u), sf(w.st, 21u), sf(w.st, 22u)), hue, light) / 255.0;
}
@compute @workgroup_size(${BRISTLES_WORKGROUP}) fn bristles(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.count) { return; }
  let un = units[u.first + gid.x];
  let c = un.x;
  let b = un.y;
  let st = cw(c, 13u);
  let n = cw(c, 3u);
  let s0 = cw(c, 2u) - u.sbase;
  let seed = cw(c, 4u);
  let width = sf(st, 10u);
  let nb = sf(st, 12u);
  let spread = sf(st, 15u);
  let total = smp[s0 + n - 1u].s;
  let r1 = rand1(seed, 21u, b);
  let r2 = rand1(seed, 22u, b);
  let r3 = rand1(seed, 23u, b);
  let paint = isPaint(st);
  let offset = -1.0 + (2.0 * (f32(b) + 0.5)) / nb + (select(spread, 0.25, paint) * (r1 - 0.5) * 2.0) / nb;
  let strength = 0.55 + 0.45 * rand1(seed, 24u, b);
  var br = Bristle(offset, strength, (width / nb) * 2.2 * (1.0 + spread * (r2 - 0.5)), (sf(st, 14u) * total + width * 8.0) * (0.7 + 0.6 * r3) * (1.0 - 0.35 * abs(offset)), -1.0, total + 1.0);
  if (paint) { br = paintBristle(vec4f(offset, width, nb, total), seed, b, sf(st, 14u)); }
  var w = Walk(st, s0, seed, b, width, br, n, liftStart(st, s0, n), n, 1.0);
  let at = RunAt(un.z - u.base, vec2f(cf(c, 14u), cf(c, 15u)), sf(st, 13u));
  if (continuousTrack(st)) {
    w.br = makeTrack(w);
    if (closedWalk(w)) { w.lift = n - 1u; }
    emitRun(w, vec2u(0u, n - 1u), LEVELS, w.br.thickness, at);
    return;
  }
  var a = 0u;
  var p = bpoint(w, 0u);
  var level = p.level;
  var sum = p.width;
  let descent = lastDescent(w);
  for (var j = 1u; j < n; j++) {
    p = bpoint(w, j);
    if (p.level != level) {
      let avg = (sum + p.width) / f32(j - a + 1u);
      if (level > 0.0 && (j > w.lift || j > descent)) {
        emitOilTail(w, vec2u(a, j), level, avg, at);
        return;
      }
      emitRun(w, vec2u(a, j), level, avg, at);
      a = j;
      level = p.level;
      sum = p.width;
    } else {
      sum += p.width;
    }
  }
  emitRun(w, vec2u(a, n - 1u), level, sum / f32(n - a), at);
}
`;
