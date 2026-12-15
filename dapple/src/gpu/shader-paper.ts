// The paper texture computed per pixel in WGSL, with the same 32-bit integer
// hash as scene/paper.ts, which computes it in TypeScript for the SVG. `q` is a paper pixel; the
// result is the valley alpha a grainy brush loses pigment to; `paperTooth` is
// the height before thresholding, which a wash's pigment settles by.
/** core/brush/random.ts's `mix` (lowbias32); u32 multiplication wraps as `Math.imul` does. */
export const MIX_WGSL = /* wgsl */ `
fn mix32(v0: u32) -> u32 {
  var x = v0;
  x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u;
  return x;
}
`;

export const PAPER_WGSL = /* wgsl */ `${MIX_WGSL}fn rnd(seed: u32, ch: u32, idx: u32) -> f32 {
  return f32(mix32(seed ^ mix32(ch * 0x9e3779b1u + mix32(idx)))) / 4294967296.0;
}
fn lattice(seed: u32, ch: u32, x: i32, y: i32) -> f32 {
  return rnd(seed, ch, (bitcast<u32>(x) * 73856093u) ^ (bitcast<u32>(y) * 19349663u));
}
fn noise2(seed: u32, ch: u32, p: vec2f) -> f32 {
  let i = floor(p); let f = p - i;
  let s = f * f * (3.0 - 2.0 * f);
  let ix = i32(i.x); let iy = i32(i.y);
  let a = lattice(seed, ch, ix, iy); let b = lattice(seed, ch, ix + 1, iy);
  let d = lattice(seed, ch, ix, iy + 1); let e = lattice(seed, ch, ix + 1, iy + 1);
  return a + (b - a) * s.x + (d - a) * s.y + (a - b - d + e) * s.x * s.y;
}
fn wrapi(v: i32, n: i32) -> i32 { return ((v % n) + n) % n; }
// Value noise on a lattice of n cells a period, at p in cells (0..n): it repeats.
fn noiseP(seed: u32, ch: u32, p: vec2f, n: i32) -> f32 {
  let i = floor(p); let f = p - i;
  let s = f * f * (3.0 - 2.0 * f);
  let x0 = wrapi(i32(i.x), n); let x1 = wrapi(i32(i.x) + 1, n);
  let y0 = wrapi(i32(i.y), n); let y1 = wrapi(i32(i.y) + 1, n);
  let a = lattice(seed, ch, x0, y0); let b = lattice(seed, ch, x1, y0);
  let d = lattice(seed, ch, x0, y1); let e = lattice(seed, ch, x1, y1);
  return a + (b - a) * s.x + (d - a) * s.y + (a - b - d + e) * s.x * s.y;
}
// The paper's height at paper pixel q, about 0..1 (mean 0.5); high is a valley. It repeats every \`period\` paper
// pixels (scene/paper.ts computes the same, for the SVG's paper tile).
// paper: (scale, lo, hi) in paper pixels; seed; period.
fn paperTooth(paper: vec3f, seed: u32, period: i32, q: vec2i) -> f32 {
  let P = f32(period);
  let n1 = max(1.0, floor(P / paper.x + 0.5)); let n2 = max(1.0, floor(P / (paper.x * 0.45) + 0.5));
  let w = vec2i(wrapi(q.x, period), wrapi(q.y, period));
  let p = vec2f(w);
  return 0.55 * noiseP(seed, 1u, p * n1 / P, i32(n1))
       + 0.3 * noiseP(seed, 2u, p * n2 / P, i32(n2))
       + 0.15 * rnd(seed, 3u, bitcast<u32>(w.y * period + w.x));
}
fn paperAt(paper: vec3f, seed: u32, width: i32, q: vec2i) -> f32 {
  let tooth = paperTooth(paper, seed, width, q);
  let f = clamp((tooth - paper.y) / (paper.z - paper.y), 0.0, 1.0);
  return round(255.0 * f * f * (3.0 - 2.0 * f)) / 255.0;
}
`;
