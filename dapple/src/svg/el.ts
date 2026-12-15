// SVG elements as plain data, and the small formatting helpers the lowering
// (lower.ts) shares with the serializer (serialize.ts).
import type { Mat } from "../scene/nodes.js";

/** An SVG element: its tag, attributes in order, and children (elements or text). */
export interface El {
  readonly tag: string;
  readonly attrs: Record<string, string>;
  readonly children: (El | string)[];
}

export type Attrs = Record<string, string>;

/** An element; attributes with an empty value (an unset `style`) are left out. */
export function el(...[tag, attrs, children]: [tag: string, attrs?: Attrs, children?: (El | string)[]]): El {
  const label = attrs?.["aria-label"];
  if (label) children = [el("title", {}, [label]), ...(children ?? [])];
  // Most attributes are already complete. Avoid copying them all on
  // every shape, including its intermediate geometry element.
  if (attrs !== undefined) {
    for (const k in attrs) {
      if (attrs[k] === "") return { tag, attrs: Object.fromEntries(Object.entries(attrs).filter((e) => e[1] !== "")), children: children ?? [] };
    }
  }
  return { tag, attrs: attrs ?? {}, children: children ?? [] };
}

/** An opacity that changes no 8-bit pixel but makes Chrome draw the element as one layer. */
export const LAYER = "0.9999";

/**
 * A rect over a box that draws nothing: the first child of a clipped layer (lower.ts, `#clip`). Without it Chrome
 * can make such a layer compositor layers of its own, and then sorts the page's items into layers again in every
 * frame in which any transform changes: 46 ms a frame on a map of 10,000 elements, under 1 ms with the rect
 * (EXPERIMENTS.md, "SVG clipped layers and the compositor"). It must come first and span the clip: last, or
 * small, it did not help.
 */
export function coverEl(b: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }): El {
  return el("rect", { x: num(b.x0), y: num(b.y0), width: num(b.x1 - b.x0), height: num(b.y1 - b.y0), fill: "none" });
}

/** Whether `n` is a `coverEl`: a rect with no paint (the lowering writes no other; a shape without paint is left out). */
export function isCover(n: El | string | undefined): boolean {
  if (n === undefined || typeof n === "string" || n.tag !== "rect" || n.attrs["fill"] !== "none") return false;
  return Object.keys(n.attrs).every((k) => k === "x" || k === "y" || k === "width" || k === "height" || k === "fill");
}

/** A number for an attribute: at most 3 decimals, no trailing zeros, no "-0". */
export function num(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
}

/** A `style` attribute from the properties that are set; "" (left out) when none is. */
export function style(parts: Record<string, string | undefined>): string {
  return Object.entries(parts)
    .filter((e): e is [string, string] => e[1] !== undefined)
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
}

/** A matrix entry or scale: 9 significant digits, since a rounded rotation or a tiny scale moves geometry far from the origin. */
export function fine(n: number): string {
  const r = Number(n.toPrecision(9));
  return Object.is(r, -0) ? "0" : String(r);
}

export const matAttr = (m: Mat): string => `matrix(${m.map(fine).join(" ")})`;
export const isIdentity = (m: Mat): boolean => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;

/** A drawing's `name`, kept for whoever reads the SVG. */
export function named(name: string | undefined): Attrs {
  return name === undefined ? {} : { "data-name": name, "aria-label": name };
}

/** Set both attributes so a run can override either part of its parent's face. */
export function fontAttrs(family: string, face: { fontSize: number; fontWeight: number | "bold" | "normal"; fontStyle: string }): Attrs {
  return {
    "font-family": family,
    "font-size": num(face.fontSize),
    "font-weight": String(face.fontWeight),
    "font-style": face.fontStyle,
  };
}

export function countEls(e: El): number {
  return 1 + e.children.reduce((n, c) => n + (typeof c === "string" ? 0 : countEls(c)), 0);
}

const REF = /url\(#([^)]+)\)/g;

/** Add to `out` the ids `e` and its children refer to (`url(#…)` and `href="#…"`); returns `out`. */
export function refsInto(...[e, out]: [e: El | string, out: Set<string>]): Set<string> {
  if (typeof e === "string") return out;
  for (const [k, v] of Object.entries(e.attrs)) {
    if (k === "href" && v.startsWith("#")) out.add(v.slice(1));
    else if (v.includes("url(#")) for (const m of v.matchAll(REF)) if (m[1] !== undefined) out.add(m[1]);
  }
  for (const c of e.children) refsInto(c, out);
  return out;
}
