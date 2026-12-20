// Use fixed WGSL for each treatment so repeated draws reuse the shader.
const SCREEN = `  let blot = vn(px.pos / 34.0) * 0.55 + vn(px.pos / 7.0) * 0.45;
  let speck = h1(floor(px.pos / 1.7));
  let wear = clamp(smoothstep(0.7, 0.86, blot) * 0.42 + step(0.978, speck) * 0.6, 0.0, 0.8) * inked;
  var o = mix(c, paper, wear);
  o = o * (0.965 + 0.07 * vn(px.pos / 2.5));`;
const LIGHT = `  let blot = vn(px.pos / 8.0);
  let speck = h1(floor(px.pos / 1.25));
  let wear = clamp(smoothstep(0.76, 0.95, blot) * 0.07 + step(0.985, speck) * 0.27, 0.0, 0.8) * inked;
  var o = mix(c, paper, wear);
  o = o * (0.969 + 0.062 * speck);`;

/** Worn ink on warm paper. The light preset keeps small moving details clear.
 * @see docs/print-styles.md */
export function printShader(preset?: "screen" | "light"): string {
  const light = preset === "light";
  return `
fn h1(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vn(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2f(1.0, 0.0)), u.x), mix(h1(i + vec2f(0.0, 1.0)), h1(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn shade(px: Pixel) -> vec3f {
  let paper = vec3f(0.937, 0.886, 0.769);
  let c = px.color.rgb;
  let inked = smoothstep(0.03, 0.12, distance(c, paper));
${light ? LIGHT : SCREEN}
  let fleck = step(0.997, h1(floor(px.pos / 2.4) + vec2f(7.0, 3.0)));
  return mix(o, vec3f(0.3, 0.24, 0.18), fleck * 0.45 * (1.0 - inked));
}`;
}
