// Placement transforms for the mesh path (mesh-place.ts): R7's snap of a
// placement's device translation, an image quad's snapped transform, and the
// nested pictures a node list places under a transform.
import { mul } from "../scene/mat.js";
import type { Mat, PictureVersion, SceneNode } from "../scene/nodes.js";

export const snap = (m: Mat): Mat => [m[0], m[1], m[2], m[3], Math.round(m[4]), Math.round(m[5])];

/**
 * The transform an image quad draws under: its vertices are in list coordinates (`local`, its placement in the list,
 * already applied), and R7 snaps the placement's device translation, so the quad moves by the snap's offset.
 */
export function snapped(...[m, local]: [Mat, Mat | undefined]): Mat {
  if (local === undefined) return m;
  const dev = mul(m, local);
  const s = snap(dev);
  return [m[0], m[1], m[2], m[3], m[4] + s[4] - dev[4], m[5] + s[5] - dev[5]];
}

/** The nested pictures placed directly in `nodes` (through `at`, groups and clips), with their device transforms under `m`. */
export function nestedOf(...[nodes, m]: [readonly SceneNode[], Mat]): [PictureVersion, Mat][] {
  const out: [PictureVersion, Mat][] = [];
  const walk = (ns: readonly SceneNode[], t: Mat): void => {
    for (const n of ns) {
      if (n.kind === "place" && n.picture.kind === "picture") out.push([n.picture, snap(mul(t, [1, 0, 0, 1, n.x, n.y]))]);
      else if (n.kind === "at") walk(n.children, mul(t, n.matrix));
      else if (n.kind === "group" || n.kind === "clip") walk(n.children, t);
    }
  };
  walk(nodes, m);
  return out;
}
