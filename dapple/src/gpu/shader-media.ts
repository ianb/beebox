// Marker dye and dry pigment on the assembled mark. Draw.pap2.w
// carries the nib, pap0.xy the device ratio and brush width.
import { NIB } from "../core/brush/presets.js";

export const MEDIA_DRAW = /* wgsl */ `
const DYE = 0.62;

// Erode the union in eight directions. The atlas cell may have been
// clipped to the viewport, so extend its edge texels at a clipping cut.
fn markerRim(d: Draw, pix: vec2f) -> f32 {
  let step = max(1.0, round(min(0.75, d.pap0.y * 0.17) * d.pap0.x));
  let q = vec2i(pix - d.covO.xy);
  let cell = vec4f(d.covA.xy, d.covO.zw);
  let diag = max(1.0, round(0.707 * step));
  var inside = 1.0;
  for (var k = 0; k < 4; k++) {
    let x = select(-1.0, 1.0, (k & 1) != 0);
    let y = select(-1.0, 1.0, (k & 2) != 0);
    let axis = vec2f(x + y, x - y) * 0.5;
    inside = min(inside, texel(auxT, q + vec2i(axis * step), cell, true).a);
    inside = min(inside, texel(auxT, q + vec2i(vec2f(x, y) * diag), cell, true).a);
  }
  return 1.0 - inside;
}

// Apply the same bounded multiply to separate strokes and to revisits
// within a mark. A channel already darker than saturated dye stays dark.
fn markerBlend(dst: vec4f, src: vec4f, cov: f32, entries: f32) -> vec4f {
  // Work with transmission over white, including the amount of light
  // that passes through unpainted ground. Cap both color and alpha
  // a little before pass three to allow for rounding between draws.
  // Convert back to premultiplied RGBA only at the end.
  let absorption = vec4f(src.a - src.rgb, src.a);
  let single = 1.0 - DYE * absorption;
  let ground = vec4f(dst.rgb, 0.0) + (1.0 - dst.a);
  let limit = min(ground, single * single * (1.0 - 0.80 * DYE * absorption));
  let extra = clamp(3.0 * entries - vec2f(1.0, 2.0), vec2f(0.0), vec2f(1.0));
  let ink = cov * absorption;
  let through = max(limit, ground * (1.0 - ink) * (1.0 - extra.x * ink) * (1.0 - extra.y * ink));
  return vec4f(through.rgb - through.a, 1.0 - through.a);
}

fn mediaCoverage(d: Draw, pix: vec2f, mark: vec4f) -> f32 {
  if (mark.a == 0.0) { return 0.0; }
  let id = d.pap2.w;
  if (id == ${NIB.marker}.0) { return mark.a * (DYE + 0.055 * markerRim(d, pix)); }
  let grain = d.pap1.w;
  let scale = max(0.1, d.pap1.z);
  let contrast = (0.5 - d.pap2.x) / 0.35;
  let q = pix + 0.5;
  let p = clamp(mark.r / mark.a, 0.0, 1.0);
  if (id == ${NIB.pencil}.0) {
    let side = d.pap0.y >= 10.0;
    // Tonal tooth throughout. Only partial edge coverage can break up.
    let fine = noise2(d.seed, 1u, q / (0.46 * scale));
    let detail = noise2(d.seed, 2u, q / (0.21 * scale));
    let tooth = grain * contrast * (mix(fine, detail, 0.32) - 0.5);
    let tone = (0.095 + 0.68 * p) * select(1.0, 0.68, side);
    let variation = mix(0.29, 0.115, p) + select(0.0, 0.21, side);
    let graphite = clamp(tone + tooth * variation, 0.055, 0.80);
    let edge = 1.0 - smoothstep(0.35, 0.95, mark.a);
    return graphite * clamp(mark.a + edge * tooth * (0.48 - 0.35 * p), 0.0, 1.0);
  }
  if (grain == 0.0) { return mark.a; }
  // Chalk skips the valleys. Rotate one lattice to break up square clumps.
  let cell = scale * 0.47;
  let uv = vec2f(0.8 * q.x + 0.6 * q.y, 0.8 * q.y - 0.6 * q.x) / cell;
  let tooth = 0.49 * noise2(d.seed, 1u, uv)
            + 0.34 * noise2(d.seed, 2u, q / (cell * 0.48))
            + 0.17 * noise2(d.seed, 3u, vec2f(uv.x + uv.y, uv.x - uv.y) * 3.5);
  let valley = 0.5 + (tooth - 0.5) * (0.65 + 0.5 * contrast);
  let threshold = mix(0.365, 0.675, p);
  let aa = clamp(0.13 / cell, 0.028, 0.085);
  let skip = smoothstep(threshold - aa, threshold + aa, valley);
  return mark.a * (1.0 - grain * skip);
}`;
