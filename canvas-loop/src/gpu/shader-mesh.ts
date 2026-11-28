// The mesh path's shaders (mesh-pass.ts). A vertex is an anchor plus a stroke
// offset in list coordinates; `lin`/`tr` take list coordinates to the layer's
// pixels. A stroke piece thinner than a device pixel is widened to one pixel
// about its anchor and its paint faded by its true width (the minimum drawn
// width): the device half-width across a segment is |det T|·hw / |T·t|, T
// the shape's whole transform and t its tangent in the shape's coordinates. Depth falls
// with the shape id (`base` + id), so a shape never blends over itself and a
// later shape lands over an earlier one. Paints follow shader-draw.ts `paint`:
// solid (premultiplied), linear and radial gradients read in the shape's own
// coordinates through the paint's inverse, stops mixed unpremultiplied, and
// `pixels` images sampled bilinearly with their edges clamped.

/** Distinct shape ids in one batch; depth is 1 − (id + 1) / IDS. */
export const IDS = 2 ** 22;

export const MESH_WGSL = /* wgsl */ `
struct U { lin: vec4f, tr: vec2f, size: vec2f, base: u32, p0: u32, p1: u32, p2: u32 }
struct Paint { color: vec4f, inv0: vec4f, inv1: vec4f, grad: vec4f, kinds: vec4u }
@group(0) @binding(0) var<uniform> u: U;
// The band being drawn: its offset in the batch's pixels and its size.
struct B { off: vec2f, size: vec2f }
@group(0) @binding(1) var<uniform> band: B;
@group(1) @binding(0) var<storage, read> paints: array<Paint>;
@group(1) @binding(1) var<storage, read> stops: array<vec4f>;
@group(2) @binding(0) var img: texture_2d<f32>;
// A glyph page (the glyph pipeline's group 1, in place of the paint table).
@group(1) @binding(2) var page: texture_2d<f32>;

struct O {
  @builtin(position) pos: vec4f,
  @location(0) l: vec2f,
  @location(1) @interpolate(flat) paint: u32,
  @location(2) fade: f32,
}

fn mapLin(v: vec2f) -> vec2f { return vec2f(u.lin.x * v.x + u.lin.z * v.y, u.lin.y * v.x + u.lin.w * v.y); }

@vertex fn vs(@location(0) p: vec2f, @location(1) o: vec2f, @location(2) paint: u32, @location(3) id: u32) -> O {
  let det = abs(u.lin.x * u.lin.w - u.lin.y * u.lin.z);
  let hw = paints[paint].inv1.w;
  // The anchor's fade: the stroke's half-width under the transform's mean scale.
  var hwd = hw * sqrt(det);
  // The offset on the device; widening grows only its part across the segment, so a widened end moves no further
  // along the line than the stroke's own ink (culling bounds hold).
  var dev = mapLin(o);
  var l = p + o;
  let lo = length(o);
  if (lo > 0.0 && hw > 0.0) {
    // The offset in the shape's own coordinates (the paint's inverse undoes the at scopes baked into the list), its
    // perpendicular there, and that tangent back in the list: the half-width across the segment under the whole
    // transform, whatever shear lies inside or outside the picture.
    let q = paints[paint].inv0;
    let ns = vec2f(q.x * o.x + q.z * o.y, q.y * o.x + q.w * o.y);
    let ls = length(ns);
    let ts = vec2f(-ns.y, ns.x) / max(ls, 1e-12);
    let dl = q.x * q.w - q.y * q.z;
    let lt = vec2f(q.w * ts.x - q.z * ts.y, -q.y * ts.x + q.x * ts.y) / dl;
    let mt = mapLin(lt);
    hwd = det / abs(dl) * ls / max(length(mt), 1e-12);
    if (hwd < 0.5) {
      let tn = mt / max(length(mt), 1e-12);
      let across = dev - dot(dev, tn) * tn;
      let grow = across * (0.5 / max(hwd, 1e-6) - 1.0);
      dev = dev + grow;
      // The same growth in list coordinates, for the paint (only here, where the transform is known invertible).
      let dm = u.lin.x * u.lin.w - u.lin.y * u.lin.z;
      l = l + vec2f(u.lin.w * grow.x - u.lin.z * grow.y, -u.lin.y * grow.x + u.lin.x * grow.y) / dm;
    }
  }
  var out: O;
  out.fade = select(1.0, clamp(2.0 * hwd, 0.0, 1.0), hw > 0.0);
  let d = mapLin(p) + dev + u.tr - band.off;
  out.pos = vec4f(d.x / band.size.x * 2.0 - 1.0, 1.0 - d.y / band.size.y * 2.0, 1.0 - f32(u.base + id + 1u) / ${IDS.toFixed(1)}, 1.0);
  out.l = l;
  out.paint = paint;
  return out;
}

fn local(q: Paint, l: vec2f) -> vec2f {
  return vec2f(q.inv0.x * l.x + q.inv0.z * l.y + q.inv1.x, q.inv0.y * l.x + q.inv0.w * l.y + q.inv1.y);
}

@fragment fn fs(i: O) -> @location(0) vec4f {
  let q = paints[i.paint];
  if (q.kinds.x == 0u) { return q.color * i.fade; }
  var l = local(q, i.l);
  var t: f32;
  if (q.kinds.x == 1u) {
    let v = q.grad.zw - q.grad.xy; let vv = dot(v, v);
    t = select(0.0, dot(l - q.grad.xy, v) / vv, vv > 0.0);
  } else {
    l.y = q.grad.y + (l.y - q.grad.y) / q.inv1.z;
    t = (length(l - q.grad.xy) - q.grad.z) / max(q.grad.w - q.grad.z, 1e-6);
  }
  t = clamp(t, 0.0, 1.0);
  let s0 = q.kinds.y; let n = q.kinds.z;
  var c = stops[s0 + 1u];
  for (var k = 1u; k < n; k++) {
    let o0 = stops[s0 + 2u * (k - 1u)].x; let o1 = stops[s0 + 2u * k].x;
    if (t >= o0) {
      let c0 = stops[s0 + 2u * (k - 1u) + 1u]; let c1 = stops[s0 + 2u * k + 1u];
      c = select(c1, mix(c0, c1, (t - o0) / max(o1 - o0, 1e-6)), t <= o1);
    }
  }
  return vec4f(c.rgb * c.a, c.a) * i.fade;
}

struct G {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) cell: vec4f,
  @location(2) @interpolate(flat) color: vec4f,
}

// A glyph quad: its corners in device px (the op's transform is a translation into the batch), texel coordinates in
// its cell, the cell on its page, its colour and id.
@vertex fn vsGlyph(@location(0) p: vec2f, @location(1) uv: vec2f, @location(2) cell: vec4f, @location(3) color: vec4f, @location(4) id: u32) -> G {
  var out: G;
  let d = p + u.tr - band.off;
  out.pos = vec4f(d.x / band.size.x * 2.0 - 1.0, 1.0 - d.y / band.size.y * 2.0, 1.0 - f32(u.base + id + 1u) / ${IDS.toFixed(1)}, 1.0);
  out.uv = uv;
  out.cell = cell;
  out.color = color;
  return out;
}

fn cellTexel(q: vec2i, cell: vec4f) -> f32 {
  if (q.x < 0 || q.y < 0 || q.x >= i32(cell.z) || q.y >= i32(cell.w)) { return 0.0; }
  return textureLoad(page, q + vec2i(cell.xy), 0).r;
}

// Coverage sampled bilinearly in the cell (transparent outside it), as shader-draw.ts samples a glyph cell.
@fragment fn fsGlyph(i: G) -> @location(0) vec4f {
  let g = i.uv - 0.5; let b = floor(g); let f = g - b; let k = vec2i(b);
  let c = mix(mix(cellTexel(k, i.cell), cellTexel(k + vec2i(1, 0), i.cell), f.x), mix(cellTexel(k + vec2i(0, 1), i.cell), cellTexel(k + vec2i(1, 1), i.cell), f.x), f.y);
  if (c <= 0.0) { discard; }
  return i.color * c;
}

fn texel(q: vec2i, size: vec2i) -> vec4f { return textureLoad(img, clamp(q, vec2i(0), size - 1), 0); }

@fragment fn fsImage(i: O) -> @location(0) vec4f {
  let q = paints[i.paint];
  let size = vec2i(textureDimensions(img));
  let g = local(q, i.l) - 0.5; let b = floor(g); let f = g - b; let k = vec2i(b);
  let c = mix(mix(texel(k, size), texel(k + vec2i(1, 0), size), f.x), mix(texel(k + vec2i(0, 1), size), texel(k + vec2i(1, 1), size), f.x), f.y);
  return c * bitcast<f32>(q.kinds.w);
}
`;

/** A resolved band laid over the layer that holds its batch: the viewport is the band's place on the layer. */
export const COMPOSITE_WGSL = /* wgsl */ `
struct C { band: vec4f, origin: vec2f }
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<uniform> c: C;
@vertex fn cv(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = array(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[i], 0.0, 1.0);
}
@fragment fn cf(@builtin(position) q: vec4f) -> @location(0) vec4f {
  return textureLoad(src, vec2i(q.xy - c.origin), 0);
}
`;
