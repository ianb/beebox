// A shape's coverage geometry for lowering, kept between frames under its
// recorded geometry's key and the linear part of its transform
// (geometry-cache.ts): flattened outlines, fill and stroke rings, and a clip's
// coverage (a one-shape clip whose outline is one simple ring reads the
// coverage atlas; other clips union per-shape winding tests).
import { polylines as flatten } from "../scene/geometry/flatten.js";
import type { Poly } from "../scene/geometry/flatten.js";
import { plainStrokeRings } from "../scene/geometry/stroke.js";
import { geomKey, linearKey } from "../scene/hash.js";
import { maxScale } from "../scene/mat.js";
import type { Geom, Mat, ShapeStyle } from "../scene/nodes.js";
import type { KeptValues, LinShape } from "./geometry-cache.js";
import { linShape, linearRings, placePiece, translated } from "./geometry-cache.js";
import type { Piece, R } from "./jobs.js";
import { cutRings, isSimpleRing } from "./rings.js";

export class ShapeGeometry {
  readonly #kept: KeptValues;

  constructor(kept: KeptValues) {
    this.#kept = kept;
  }

  /** `g` flattened for the scale of `m`. */
  #polys(g: Geom, m: Mat): readonly Poly[] {
    const sc = maxScale(m);
    return this.#kept.get(`p|${geomKey(g)}|${sc}`, () => flatten(g, sc));
  }

  /** `g`'s fill rings under the linear part of `m`. */
  fill(g: Geom, m: Mat): LinShape {
    return this.#kept.get(`f|${geomKey(g)}|${linearKey(m)}`, () => linShape(linearRings(this.#polys(g, m).map((p) => p.pts).filter((r) => r.length >= 6), m)));
  }

  /** `g`'s plain stroke rings under the linear part of `m`. */
  stroke(g: Geom, a: { style: ShapeStyle; m: Mat }): LinShape {
    const { style: s, m } = a;
    return this.#kept.get(`s|${geomKey(g)}|${s.strokeWidth}|${s.strokeLinecap}|${s.strokeLinejoin}|${s.strokeMiterlimit}|${s.strokeDasharray?.join(",") ?? ""}|${s.strokeDashoffset}|${linearKey(m)}`, () => {
      const at = { style: s, scale: maxScale(m) };
      const rings = plainStrokeRings(this.#polys(g, m), at);
      return linShape(linearRings(rings, m));
    });
  }

  /** Whether `g` under `m` is one simple closed ring (no edge touching another). */
  simple(g: Geom, m: Mat): boolean {
    if (g.kind === "rect" || g.kind === "ellipse" || g.kind === "arc") return true;
    return this.#kept.get(`simple|${geomKey(g)}|${linearKey(m)}`, () => {
      const rings = this.fill(g, m).live;
      return rings.length === 1 && rings[0] !== undefined && isSimpleRing(rings[0]);
    });
  }

  /** A clip's coverage in device pixels, cut to `cut`: a piece for one simple shape, else one set of rings per distinct shape. */
  clip(shapes: readonly Geom[], a: { m: Mat; cut: R }): { piece: Piece | undefined } | { shapes: number[][][] } {
    const { m, cut } = a;
    // Repeats of one shape are that shape: the union of equal shapes is the shape.
    const distinct = [...new Map(shapes.map((g) => [geomKey(g), g])).values()];
    const only = distinct.length === 1 ? distinct[0] : undefined;
    if (only !== undefined && this.simple(only, m)) return { piece: placePiece(this.fill(only, m), { tx: m[4], ty: m[5], cut }) };
    return { shapes: distinct.map((g) => cutRings(translated(this.fill(g, m).rings, [m[4], m[5]]), cut)).filter((rings) => rings.length > 0) };
  }
}
