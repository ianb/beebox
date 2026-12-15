// Bristle geometry and paint supply. Dry brush, acrylic and gouache
// draw one strip per hair. Contact
// narrows inside that strip as the brush runs dry or leaves the paper.
import { NIB } from "../core/brush/presets.js";

export const TRACKS = /* wgsl */ `
fn continuousTrack(st: u32) -> bool { return dryBrush(st) || sf(st, 16u) >= 2.0; }
fn dryBrush(st: u32) -> bool { return sf(st, 5u) == ${NIB.bristle}.0; }
fn closedWalk(w: Walk) -> bool {
  let a = smp[w.s0];
  let z = smp[w.s0 + w.n - 1u];
  return continuousTrack(w.st) && cw(a.contour - u.cbase, 8u) != 0u && a.p == z.p;
}

// At a sharp turn the sample normal jumps by up to two units. Applying
// that whole offset in one segment folds inside hairs back across the
// mark. Spread just that jump over a brush width on either side. Don't
// normalize the result: the projected brush face contracts at the turn.
fn stripNormal(w: Walk, j: u32) -> vec2f {
  let c = smp[w.s0 + j];
  var normal = vec2f(c.nx, c.ny);
  let step = max(smp[w.s0 + 1u].s, 0.001);
  let span = min(16.0 * step, w.width);
  let reach = u32(ceil(span / step));
  for (var k = max(j, reach) - reach; k < min(j + reach, w.n - 1u); k++) {
    let a = smp[w.s0 + k];
    let b = smp[w.s0 + k + 1u];
    if (a.nx * b.nx + a.ny * b.ny < 0.5) {
      let at = (a.s + b.s) * 0.5;
      let turn = clamp(0.5 + 0.5 * (c.s - at) / span, 0.0, 1.0);
      normal += (turn - select(0.0, 1.0, j > k)) * vec2f(b.nx - a.nx, b.ny - a.ny);
    }
  }
  if (closedWalk(w) && (j == 0u || j == w.n - 1u)) {
    let first = smp[w.s0]; let last = smp[w.s0 + w.n - 1u];
    normal = 0.5 * vec2f(first.nx + last.nx, first.ny + last.ny);
  }
  return normal;
}

// Keep lateral drift coherent. Closed contours meet at the same offset.
fn trackDrift(w: Walk, s: f32) -> f32 {
  let total = smp[w.s0 + w.n - 1u].s;
  let seam = select(1.0, smooth01(0.0, 0.8 * w.width, min(s, total - s)), closedWalk(w));
  if (dryBrush(w.st)) {
    // A different drift wavelength on each hair avoids synchronized
    // turns. A fast, smaller displacement breaks up long parallel runs.
    let rate = 0.95 + 1.25 * rand1(w.seed, 707u, w.b);
    let x = s / (max(10.0, w.width) * rate);
    let sweep = noiseCh(w.seed, 200u + w.b, x);
    let bend = noiseCh(w.seed, 400u + w.b, x * 2.7);
    return seam * (1.45 * sweep + 0.32 * bend) / sf(w.st, 12u);
  }
  let motion = noiseCh(w.seed, 200u + w.b, s / max(16.0, 1.5 * w.width));
  return seam * 0.019 * motion;
}

// A paint-body bristle (k: its offset, the stroke width, the bristle count, the contour's length): by strand
// of four and by bristle, from the seed, its paint share, strip thickness (overlapping its neighbors),
// where its paint runs out, and its start and end. Outer bristles touch down later (a soft, rounded entry);
// lift-off is a slant across the width plus a length per strand and bristle, so the end is cut ragged.
// Ends reach up to 0.25 of the width past the path.
fn paintBristle(k: vec4f, seed: u32, b: u32, load: f32) -> Bristle {
  let offset = k.x; let width = k.y; let total = k.w;
  let share = (0.8 + 0.4 * rand1(seed, 700u, b / 4u)) * (0.88 + 0.24 * rand1(seed, 701u, b));
  let dryAt = (load * total + width * 2.0) * share * (1.0 - 0.25 * offset * offset);
  let thick = (width / k.z) * 1.6 * (0.75 + 0.6 * rand1(seed, 702u, b));
  let span = min(width, total);
  let reach = 0.25 * span;
  let start = min(0.25 * total, span * (0.22 * offset * offset + 0.05 * rand1(seed, 703u, b))) - reach;
  let re = 0.65 * rand1(seed, 704u, b / 4u) + 0.35 * rand1(seed, 705u, b);
  let slant = select(-1.0, 1.0, rand1(seed, 706u, 0u) > 0.5);
  let end = total + reach - min(0.3 * total + reach, span * (0.06 * (1.0 + slant * offset) + 0.12 * offset * offset + 0.18 * re * re));
  return Bristle(offset, 1.0, thick, dryAt, start, end);
}

fn makeTrack(w: Walk) -> Bristle {
  var br = w.br;
  let count = sf(w.st, 12u);
  let total = smp[w.s0 + w.n - 1u].s;
  let span = min(total, w.width);
  let unit = w.width / count;
  let load = sf(w.st, 14u);
  let r = rand1(w.seed, 702u, w.b);
  let life = rand1(w.seed, 703u, w.b);
  if (dryBrush(w.st)) {
    // A clump starts fuller and usually carries more paint.
    let charge = 0.62 * life + 0.38 * r;
    br.thickness = unit * (0.43 + 1.46 * r + 0.20 * life);
    br.dryAt = (load * total + 1.6 * span) * (0.51 + 1.04 * charge);
    br.start = 0.22 * span * rand1(w.seed, 705u, w.b);
    br.end = total - 0.44 * span * (1.0 - charge);
  } else {
    // Smooth paint has a continuous body. Give some lanes enough supply
    // to carry the release even in the faster-drying acrylic.
    br.thickness = unit * (1.62 + 0.34 * r);
    br.dryAt = (load * total + 1.8 * span) * (0.79 + 0.54 * life);
    br.start *= 0.5;
    br.end = total + 0.08 * span * (1.0 - abs(br.offset));
  }
  if (closedWalk(w)) {
    br.start = 0.0;
    br.end = total;
  }
  return br;
}

fn lineCorner(w: Walk, j: u32) -> Corner {
  let c = smp[w.s0 + j];
  let total = smp[w.s0 + w.n - 1u].s;
  let span = min(w.width, total);
  let reach = abs(w.br.offset) * 0.48 + 0.19 * (1.0 - w.br.strength);
  var contact = smooth01(reach - 0.09, reach + 0.14, c.p);
  // Vary the amount in contact inside the conservative strip.
  let seam = select(1.0, smooth01(0.0, span, min(c.s, total - c.s)), closedWalk(w));
  let swell = noiseCh(w.seed, 500u + w.b, c.s / max(7.0, 0.8 * span));
  contact *= 0.87 + 0.13 * seam * swell;
  if (!closedWalk(w) && w.n > 2u) {
    let cut = min(w.br.end, w.br.dryAt);
    let at = smooth01(w.br.start, w.br.start + 0.15 * span, c.s);
    let out = smooth01(0.0, min(0.74 * span, 0.35 * cut), cut - c.s);
    contact *= at * out;
    if (j > w.lift) {
      let h = lifted(w, c);
      // The oil taper, with each hair leaving at its own reach.
      contact *= (1.0 - 0.62 * h) * (1.0 - smooth01(0.78, 1.0, h));
    }
  }
  // The marker in iv.w distinguishes a real zero-width tip from a
  // custom bristle vertex, whose four iv components are all zero.
  return Corner(vec4f(0.0, 0.0, 0.0, 1.0), vec4f(contact, 0.0, 0.0, 0.0));
}

// Monotone supply prevents dry strips reappearing as detached dashes.
// Contact with the paper still follows the hand. The oil lift function
// substitutes the full-pressure supply during the final release.
fn levelFilm(w: Walk, s: f32, p: f32) -> f32 {
  let reach = 0.56 * abs(w.br.offset);
  let touching = smooth01(reach - 0.23, reach + 0.12, p);
  let left = select(1.0 - s / w.br.dryAt, 1.0, closedWalk(w));
  return 1.4 * touching * smooth01(0.0, 0.32, left);
}
`;
