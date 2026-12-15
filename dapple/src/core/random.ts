// Seeded randomness for code that runs where neither `UpdateTools.random` nor
// `DrawTools.noise` reaches: module constants, sibling helpers, scene code shared
// by `update` and `draw`. The algorithms are the ones the dapple figures
// copied between folders, kept exactly, so a figure that switches to these
// draws the same pixels.

/**
 * A repeatable 0..1 value for a point and a salt: the same arguments always
 * give the same answer. Use it for random-access choices (this tree's height,
 * that brick's shade). `x` and `y` are rounded to about a hundredth.
 */
export function hash(...args: [x: number, y?: number, salt?: number]): number {
  const [x, y, salt] = args;
  let h = Math.imul(Math.round(x * 97) | 0, 374761393) ^ Math.imul(Math.round((y ?? 0) * 89) | 0, 668265263) ^ Math.imul((salt ?? 0) | 0, 2147483587);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * A seeded stream of 0..1 values (mulberry32; seed 0 acts as 1). It keeps
 * state between calls, so make one where you use it and use it up there:
 * `const r = rng(12); const stars = Array.from({ length: 40 }, () => [r() * W, r() * H])`.
 * A generator kept at module level and called from `draw` makes the image
 * depend on what was drawn before; use `hash` for that instead.
 */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 1D value noise in -1..1: a wandering line, one bump per unit of `x`. Different salts give unrelated lines. */
export function noise1(x: number, salt: number): number {
  const i = Math.floor(x);
  const u = x - i;
  const f = u * u * (3 - 2 * u);
  return (hash(i, 0, salt) * (1 - f) + hash(i + 1, 0, salt) * f) * 2 - 1;
}
