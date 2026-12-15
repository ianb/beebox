// Both paint tables store normalized, ordered stops as pairs of vec4s.
// At equal offsets the last stop wins. Mix straight colors, then premultiply.
export const GRADIENT_WGSL = /* wgsl */ `
fn gradient(pos: vec2f, kind: u32, g: vec4f, scaleY: f32, start: u32, count: u32) -> vec4f {
  var t: f32;
  if (kind == 1u) {
    let v = g.zw - g.xy;
    let vv = dot(v, v);
    t = select(1.0, dot(pos - g.xy, v) / vv, vv > 0.0);
  } else {
    let delta = (pos - g.xy) / vec2f(1.0, scaleY);
    t = select(1.0, (length(delta) - g.z) / (g.w - g.z), g.w > g.z);
  }
  t = clamp(t, 0.0, 1.0);
  var c = stops[start + 1u];
  for (var i = 1u; i < count; i++) {
    let k = start + 2u * i;
    let lo = stops[k - 2u].x;
    let hi = stops[k].x;
    if (t < lo) { break; }
    if (t < hi) {
      c = mix(c, stops[k + 1u], (t - lo) / (hi - lo));
      break;
    }
    c = stops[k + 1u];
  }
  return vec4f(c.rgb * c.a, c.a);
}
`;
