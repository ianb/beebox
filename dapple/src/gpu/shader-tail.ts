// Bristle lift-off in shader-bristle.ts's compute pass. A light entry grows from zero contact.
// At lift each strip thins continuously, even if it ran dry and touched down again.
// The packed vertex stays the same size: runVs decodes lift from the end distance.

export const OIL_WGSL = /* wgsl */ `
fn tapers(st: u32) -> bool { return isPaint(st) || dryBrush(st); }

// Only the final descending pressure ramp, at most the last 40%. Stop
// before an earlier dip or the loaded body. A constant or rising exit,
// another medium, or a single sample returns the no-lift sentinel.
fn liftStart(st: u32, s0: u32, n: u32) -> u32 {
  let last = n - 1u;
  let tip = smp[s0 + last];
  if (!tapers(st) || tip.p > 0.35) { return last; }
  var j = last;
  while (j > 0u) {
    let here = smp[s0 + j];
    let before = smp[s0 + j - 1u];
    if (here.t <= 0.6 || here.p >= 0.88 || before.p < here.p) { break; }
    j -= 1u;
  }
  return select(last, j, smp[s0 + j].p > tip.p + 0.08);
}

// Blend distance with pressure so eased keyframes don't stall at the tip.
fn lifted(w: Walk, c: Sample) -> f32 {
  let a = smp[w.s0 + w.lift];
  let z = smp[w.s0 + w.n - 1u];
  let along = (c.s - a.s) / max(0.0001, z.s - a.s);
  let drop = (a.p - c.p) / max(0.0001, a.p - z.p);
  return clamp(mix(along, drop, 0.7), 0.0, 1.0);
}

// Replace the pressure gate with continuous contact. Use the same paint
// supply and slow noise, including bristles that run dry before release.
// Negative end distance carries lift to runVs. The taper closes the tip.
fn liftCorner(w: Walk, c: Sample, original: Corner) -> Corner {
  var out = original;
  let h = lifted(w, c);
  let available = film(w, c.s, 1.0);
  // The brush stays splayed. Paper shows first between strips, then within them (paintFs).
  let supply = 0.65 + 0.35 * rand1(w.seed, 710u, w.b);
  let width = (1.0 - 0.62 * h) * (1.0 - smooth01(0.78, 1.0, h));
  let load = mix(1.0, 0.48 * supply, h);
  out.iv.w = mix(original.iv.w, available * load, smooth01(0.0, 0.25, h));
  out.iw.x *= width;
  out.iw.y = -h;
  return out;
}

// A bristle can run dry even on the plateau before pressure falls. Include that plateau,
// stopping at a recovery so a dip in the middle keeps its gaps.
fn lastDescent(w: Walk) -> u32 {
  let last = w.n - 1u;
  if (!tapers(w.st)) { return last; }
  var j = w.lift;
  while (j > 0u) {
    let c = smp[w.s0 + j];
    if (c.t <= 0.6 || smp[w.s0 + j - 1u].p < c.p) { break; }
    j -= 1u;
  }
  return select(last, j, smp[w.s0 + j].p > smp[w.s0 + last].p);
}

// Scan beyond a dry gap for the last painted segment. If a later run reaches lift,
// keep its average width there so joining it to the loaded run does not thicken the tip.
struct Contact { end: u32, scale: f32 };
fn lastContact(w: Walk, first: u32, avg: f32) -> Contact {
  let last = w.n - 1u;
  var end = first;
  var start = first;
  var sum = 0.0;
  for (var j = first + 1u; j <= last; j++) {
    let p = bpoint(w, j);
    if (p.level > 0.0 && j < last) {
      if (end < j) { start = j; sum = 0.0; }
      sum += p.width;
      end = j + 1u;
    } else if (end == j && j > w.lift) {
      let tailAvg = (sum + p.width) / f32(j - start + 1u);
      return Contact(last, tailAvg / avg);
    }
  }
  return Contact(end, 1.0);
}

fn oilCorner(w: Walk, j: u32, run: vec2u, original: Corner) -> Corner {
  let c = smp[w.s0 + j];
  if (!tapers(w.st)) { return original; }
  var out = original;
  let span = min(0.8 * w.width, 0.25 * smp[w.s0 + w.n - 1u].s);
  if (w.tailScale != 1.0) {
    let blend = smooth01(-span, 0.0, c.s - smp[w.s0 + w.lift].s);
    out.iw.x *= mix(1.0, w.tailScale, blend);
  }
  if (j > w.lift) { return liftCorner(w, c, out); }
  var contact = 1.0;
  // Ease in each strip at its existing touchdown on a light rising
  // start. Don't move the start, dry it out or add streaks.
  let a = smp[w.s0 + run.x];
  if (smp[w.s0].p <= 0.35 && a.t < 0.25 && smp[w.s0 + run.x + 1u].p > a.p) {
    contact = smooth01(0.0, span, c.s - a.s);
  }
  if (w.cut < w.n) {
    let cut = smp[w.s0 + w.cut].s;
    let z = smp[w.s0 + min(run.y, w.lift)].s;
    // Keep a faint thread between contacts. Blend back to the strip's own width
    // and film at lift, where paintFs takes over the streaks.
    let bridge = smooth01(-span, 0.0, c.s - cut) * smooth01(0.0, span, z - c.s);
    let thin = 1.0 - smooth01(0.04, 0.42, original.iv.w);
    out.iw.x *= 1.0 - 0.35 * thin * bridge;
    out.iv.w = max(original.iv.w, 0.14 * bridge);
    if (run.y <= w.lift && z - c.s < span &&
        (run.y < w.n - 1u || paintOn(w, smp[w.s0 + run.y]) == 0.0)) {
      // Only round a real cut. Leave the loaded cap short and solid.
      let fade = select(span, 0.5 * span, w.lift == w.n - 1u);
      contact *= smooth01(0.0, fade, z - c.s);
    }
  }
  out.iw.x *= contact;
  // paintFs converts film to alpha between 0.04 and 0.55.
  out.iv.w *= contact;
  return out;
}

// Carry a painted strip through lift. Before lift, join intermittent contact
// on the final descent and clear any unused segments after the last cut.
fn emitOilTail(w: Walk, run: vec2u, level: f32, avg: f32, at: RunAt) {
  let last = w.n - 1u;
  if (run.y > w.lift) {
    emitRun(w, vec2u(run.x, last), level, avg, at);
    return;
  }
  let tail = lastContact(w, run.y, avg);
  var joined = w;
  joined.cut = run.y;
  joined.tailScale = tail.scale;
  emitRun(joined, vec2u(run.x, tail.end), level, avg, at);
  if (tail.end < last) { emitRun(w, vec2u(tail.end, last), 0.0, 0.0, at); }
}
`;
