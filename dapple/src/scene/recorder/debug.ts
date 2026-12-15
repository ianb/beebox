// Debug boxes (section 8) gathered from a recorded scene: each `debug` node in
// canvas coordinates under its `at` scopes, and, inside a placed symbol, once
// per placement under that placement. So a box in a symbol moves with it and
// is there whether or not the symbol recorded this frame.
import type { Vec2 } from "../../core/paint.js";
import { IDENTITY, apply, mul } from "../mat.js";
import type { Mat, SymbolVersion, SceneNode } from "../nodes.js";

/** A labelled box for `run --outline`, in canvas coordinates. */
export interface DebugBox {
  readonly label: string;
  readonly corners: readonly Vec2[];
}

/** Boxes gathered at most: a box in a symbol placed many times over, nested, would otherwise multiply without end. */
const MOST = 10_000;

/**
 * Per symbol version, only the branches of its drawing that lead to a debug box (each kept node a copy holding just
 * those branches), found once: placing a version many times walks those branches alone, not its ordinary drawing.
 */
const branches = new WeakMap<SymbolVersion, readonly SceneNode[]>();

function prune(nodes: readonly SceneNode[]): SceneNode[] {
  return nodes.flatMap((n): SceneNode[] => {
    switch (n.kind) {
      case "debug":
        return [n];
      case "at":
      case "group":
      case "clip": {
        const children = prune(n.children);
        return children.length === 0 ? [] : [{ ...n, children }];
      }
      case "mask": {
        const [mask, body] = [prune(n.mask), prune(n.body)];
        return mask.length + body.length === 0 ? [] : [{ ...n, mask, body }];
      }
      case "use":
        return n.symbol.kind === "symbol" && branchesOf(n.symbol).length > 0 ? [n] : [];
      case "shape":
      case "background":
      case "text":
      case "light":
        return [];
    }
  });
}

function branchesOf(v: SymbolVersion): readonly SceneNode[] {
  let hit = branches.get(v);
  if (hit === undefined) {
    hit = prune(v.children);
    branches.set(v, hit);
  }
  return hit;
}

function walk(nodes: readonly SceneNode[], a: { m: Mat; out: DebugBox[] }): void {
  for (const n of nodes) {
    if (a.out.length >= MOST) return;
    switch (n.kind) {
      case "debug": {
        const { x, y, w, h } = n;
        a.out.push({ label: n.label, corners: [apply(a.m, [x, y]), apply(a.m, [x + w, y]), apply(a.m, [x + w, y + h]), apply(a.m, [x, y + h])] });
        break;
      }
      case "at":
        walk(n.children, { ...a, m: mul(a.m, n.matrix) });
        break;
      case "group":
      case "clip":
        walk(n.children, a);
        break;
      case "mask":
        walk(n.mask, a);
        walk(n.body, a);
        break;
      case "use":
        if (n.symbol.kind === "symbol") walk(branchesOf(n.symbol), { ...a, m: mul(a.m, [1, 0, 0, 1, n.x, n.y]) });
        break;
      case "shape":
      case "background":
      case "text":
      case "light":
        break;
    }
  }
}

export function debugBoxesOf(nodes: readonly SceneNode[]): DebugBox[] {
  const out: DebugBox[] = [];
  walk(nodes, { m: IDENTITY, out });
  return out;
}
