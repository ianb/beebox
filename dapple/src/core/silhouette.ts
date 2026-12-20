import { SketchUsageError } from "./errors.js";
import type { Vec2 } from "./tea.js";

export interface TriangleMesh {
  /** Packed right, up, toward viewer, in world units. */
  readonly positions: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
  /** One positive integer per triangle. Zero is reserved for empty space. */
  readonly inks: ArrayLike<number>;
}
export interface SilhouetteView {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly origin: Vec2;
  /** Radians. Positive yaw turns the front toward screen right. */
  readonly yaw?: number;
  readonly pitch?: number;
  /** Relabel a visible sample, for instance to split a material into two tones. */
  readonly shade?: (ink: number, slope: Vec2) => number;
}

// Follow oriented cell edges. A right turn keeps diagonally touching islands
// separate. Hole boundaries wind opposite to the exterior.
function trace(edges: Map<number, number>, stride: number): Vec2[][] {
  const loops: Vec2[][] = [];
  const step = [1, stride, -1, -stride];
  for (const start of edges.keys()) {
    if (!edges.get(start)) continue;
    let p = start,
      d = 0;
    const points: Vec2[] = [];
    do {
      const mask = edges.get(p) ?? 0;
      if (!mask) break;
      if (mask & (1 << (d + 1) % 4)) d = (d + 1) % 4;
      else if (!(mask & (1 << d))) d = (d + 3) % 4;
      if (!(mask & (1 << d))) d = (d + 3) % 4;
      edges.set(p, mask & ~(1 << d));
      points.push([p % stride, Math.floor(p / stride)]);
      p += step[d] ?? 0;
    } while (p !== start);
    if (points.length >= 4) loops.push(points);
  }
  return loops;
}

/** Orthographic visibility first, then closed 2D contours. No renderer state. */
export function projectSilhouette(mesh: TriangleMesh, view: SilhouetteView) {
  return contours(projectInks(mesh, view), view.width);
}

/** Nearest visible ink at each sample, after shading. Row-major from the
 * top left, zero for background. A fresh buffer owned by the caller. */
export function projectInks(mesh: TriangleMesh, view: SilhouetteView): Uint32Array {
  const {
    width: w,
    height: h,
    scale,
    origin: [ox, oy],
    yaw = 0,
    pitch = 0,
    shade,
  } = view;
  const { positions, indices, inks } = mesh;
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w <= 0 ||
    h <= 0 ||
    w * h > 4194304 ||
    !(scale > 0) ||
    ![scale, ox, oy, yaw, pitch].every(Number.isFinite) ||
    positions.length % 3 ||
    indices.length !== 3 * inks.length
  ) {
    throw new SketchUsageError({
      detail:
        "Expected a positive silhouette grid up to 4194304 cells, a positive scale, XYZ vertices and one ink per indexed triangle.",
    });
  }
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    a = Math.cos(pitch),
    b = Math.sin(pitch);
  const xyz = new Float64Array(positions.length);
  for (let i = 0; i < xyz.length; i += 3) {
    const x = positions[i] ?? 0,
      y = positions[i + 1] ?? 0,
      z = positions[i + 2] ?? 0;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
      throw new SketchUsageError({ detail: "Expected finite silhouette positions." });
    const t = c * z - s * x;
    xyz[i] = ox + scale * (c * x + s * z);
    xyz[i + 1] = oy - scale * (a * y - b * t);
    xyz[i + 2] = scale * (a * t + b * y);
  }
  const { depth, labels } = visibility({ indices, inks, xyz }, view);
  if (shade) applyTones({ depth, labels }, { shade, w });
  return labels;
}

function checkInk(ink: number) {
  if (ink < 1 || !Number.isInteger(ink) || ink > 4294967295)
    throw new SketchUsageError({ detail: "Silhouette inks must be positive 32-bit integers." });
}

function visibility(
  { indices, inks, xyz }: Pick<TriangleMesh, "indices" | "inks"> & { xyz: Float64Array },
  { width: w, height: h }: SilhouetteView,
) {
  const depth = new Float32Array(w * h).fill(-Infinity),
    labels = new Uint32Array(w * h);
  for (let i = 0; i < indices.length; i += 3) triangle(i);
  return { depth, labels };
  function triangle(i: number) {
    const j = 3 * (indices[i] ?? -1),
      k = 3 * (indices[i + 1] ?? -1),
      l = 3 * (indices[i + 2] ?? -1);
    const x = xyz[j],
      y = xyz[j + 1],
      z = xyz[j + 2],
      x1 = xyz[k],
      y1 = xyz[k + 1],
      z1 = xyz[k + 2],
      x2 = xyz[l],
      y2 = xyz[l + 1],
      z2 = xyz[l + 2];
    const ink = inks[i / 3] ?? 0;
    if (
      j % 3 !== 0 ||
      k % 3 !== 0 ||
      l % 3 !== 0 ||
      x === undefined ||
      y === undefined ||
      z === undefined ||
      x1 === undefined ||
      y1 === undefined ||
      z1 === undefined ||
      x2 === undefined ||
      y2 === undefined ||
      z2 === undefined
    ) {
      throw new SketchUsageError({ detail: "A silhouette triangle refers to a missing vertex." });
    }
    checkInk(ink);
    const dx = x1 - x,
      dy = y1 - y,
      ex = x2 - x,
      ey = y2 - y,
      det = dx * ey - ex * dy;
    if (Math.abs(det) < 1e-9) return;
    const left = Math.max(0, Math.ceil(Math.min(x, x1, x2) - 0.5)),
      right = Math.min(w - 1, Math.floor(Math.max(x, x1, x2) - 0.5));
    const top = Math.max(0, Math.ceil(Math.min(y, y1, y2) - 0.5)),
      bottom = Math.min(h - 1, Math.floor(Math.max(y, y1, y2) - 0.5));
    for (let py = top; py <= bottom; py++) {
      for (let px = left; px <= right; px++) {
        const u = ((px + 0.5 - x) * ey - (py + 0.5 - y) * ex) / det;
        const v = ((py + 0.5 - y) * dx - (px + 0.5 - x) * dy) / det;
        if (u < -1e-8 || v < -1e-8 || u + v > 1.00000001) continue;
        const q = py * w + px,
          d = z + u * (z1 - z) + v * (z2 - z);
        if (d > (depth[q] ?? -Infinity)) {
          depth[q] = d;
          labels[q] = ink;
        }
      }
    }
  }
}

function applyTones(
  { depth, labels }: { depth: Float32Array; labels: Uint32Array },
  { shade, w }: { shade: NonNullable<SilhouetteView["shade"]>; w: number },
) {
  for (let q = 0; q < labels.length; q++) {
    const ink = labels[q];
    if (!ink) continue;
    const z = depth[q] ?? 0;
    const diff = (i: number) => Math.max(-3, Math.min(3, (depth[i] ?? z) - z));
    const x = q % w;
    const tone = shade(ink, [
      ((x < w - 1 ? diff(q + 1) : 0) - (x ? diff(q - 1) : 0)) / 2,
      (diff(q + w) - diff(q - w)) / 2,
    ]);
    checkInk(tone);
    labels[q] = tone;
  }
}

function contours(labels: Uint32Array, w: number) {
  const boundaries = new Map<number, Map<number, number>>(),
    outer = new Map<number, number>();
  const stride = w + 1;
  function edge(...[ink, other, p, d]: [number, number, number, number]) {
    if (other === ink) return;
    let list = boundaries.get(ink);
    if (!list) {
      list = new Map();
      boundaries.set(ink, list);
    }
    list.set(p, (list.get(p) ?? 0) | (1 << d));
    if (!other) outer.set(p, (outer.get(p) ?? 0) | (1 << d));
  }
  for (let i = 0; i < labels.length; i++) {
    const ink = labels[i];
    if (!ink) continue;
    const x = i % w,
      p = i + Math.floor(i / w);
    edge(ink, labels[i - w] ?? 0, p, 0);
    edge(ink, x === w - 1 ? 0 : (labels[i + 1] ?? 0), p + 1, 1);
    edge(ink, labels[i + w] ?? 0, p + stride + 1, 2);
    edge(ink, x === 0 ? 0 : (labels[i - 1] ?? 0), p + stride, 3);
  }
  const regions = new Map<number, Vec2[][]>();
  for (const [ink, edges] of boundaries) regions.set(ink, trace(edges, stride));
  return { outline: trace(outer, stride), regions };
}
