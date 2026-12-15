import type { Geom, Mat, SceneNode } from "../scene/nodes.js";
import type { Box } from "../scene/bounds.js";
import { mul } from "../scene/mat.js";
import { keyOf } from "../scene/hash.js";
import { type Defs, regionOf } from "./defs.js";
import { el, matAttr, named, type El } from "./el.js";
import type { Here } from "./lower.js";

export class Eraser {
  // A plain group is an "at". Erase must see previous siblings outside
  // that transform or clip. Only open these wrappers when they contain an
  // erase reading this target. An isolated group starts a new list.
  readonly #erasing = new WeakMap<SceneNode, boolean>();

  reads(n: SceneNode): boolean {
    if (n.kind === "shape") return n.style.erase;
    if (n.kind === "text" || n.kind === "use") return n.erase;
    if (n.kind !== "at" && n.kind !== "clip") return false;
    let value = this.#erasing.get(n);
    if (value === undefined) {
      value = n.children.some(c => this.reads(c));
      this.#erasing.set(n, value);
    }
    return value;
  }

  draw(ns: readonly SceneNode[], options: {
    here: Here;
    defs: Defs;
    box: Box | null;
    node: (n: SceneNode, at: Here) => El[];
    pending: (shapes: readonly Geom[], m: Mat) => Here["clips"][number];
  }): El[] {
    const { here, defs, box, node, pending } = options;
    let out: El[] = [];
    let cuts: El[] = [];
    const flush = () => {
      if (cuts.length > 0 && box && out.length > 0) {
        const region = regionOf(box);
        // White OUT eraser, using alpha even for white, gradient, text,
        // filtered and placed erasers. Consecutive cuts share one mask.
        const f = defs.keyed("out|" + keyOf(region), "f", id =>
          el("filter", { id, filterUnits: "userSpaceOnUse", ...region }, [
            el("feFlood", { "flood-color": "white", result: "full" }),
            el("feComposite", { in: "full", in2: "SourceAlpha", operator: "out" }),
          ]));
        const mask = defs.keyed("erase|" + f + "|" + keyOf(cuts), "m", id =>
          el("mask", { id, "mask-type": "alpha", maskUnits: "userSpaceOnUse", ...region }, [
            el("g", { filter: `url(#${f})` }, cuts),
          ]));
        out = [el("g", { mask: `url(#${mask})` }, out)];
      }
      cuts = [];
    };
    const visit = (list: readonly SceneNode[], a: { at: Here; wrap: (kids: El[]) => El[] }) => {
      const { at, wrap } = a;
      for (const n of list) {
        const erase = this.reads(n);
        if (erase && n.kind === "at") {
          visit(n.children, { at: { ...at, m: mul(at.m, n.matrix) },
            wrap: kids => wrap([el("g", { transform: matAttr(n.matrix), ...named(n.name) }, kids)]) });
        } else if (erase && n.kind === "clip") {
          visit(n.children, { at: { ...at, clips: [...at.clips, pending(n.shapes, at.m)] }, wrap });
        } else {
          const kids = node(n, at);
          if (kids.length === 0) continue;
          if (!erase && cuts.length > 0) flush();
          for (const child of wrap(kids)) (erase ? cuts : out).push(child);
        }
      }
    };
    visit(ns, { at: here, wrap: kids => kids });
    flush();
    return out;
  }
}
