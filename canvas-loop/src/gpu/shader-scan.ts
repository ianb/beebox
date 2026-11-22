// The shader effects a scene uses, for `prepare` to compile before the frame:
// every group's and style's `effects.shader`, inside placed pictures too,
// including versions recorded in earlier frames whose bodies did not run this
// frame. Memoised per picture version.
import type { Effects } from "../core/tea.js";
import type { PictureVersion, Scene, SceneNode } from "../scene/nodes.js";
import { nodeName } from "../scene/outline.js";
import type { FoundShader } from "./shader-user.js";
import { shaderUnit } from "./shader-user.js";

const memo = new WeakMap<PictureVersion, readonly FoundShader[]>();

function scan(nodes: readonly SceneNode[], a: { path: string; out: FoundShader[] }): void {
  for (const [i, n] of nodes.entries()) {
    const name = nodeName(n, i + 1);
    const path = a.path === "" ? name : `${a.path} > ${name}`;
    const add = (e: Effects | undefined): void => {
      if (e?.shader !== undefined) a.out.push({ source: shaderUnit(e.shader).source, where: path });
    };
    switch (n.kind) {
      case "shape":
        add(n.style.effects);
        break;
      case "group":
        add(n.effects);
        scan(n.children, { path, out: a.out });
        break;
      case "at":
      case "clip":
        scan(n.children, { path, out: a.out });
        break;
      case "mask":
        scan(n.body, { path, out: a.out });
        scan(n.mask, { path, out: a.out });
        break;
      case "place":
        if (n.picture.kind === "picture") for (const s of pictureShaders(n.picture)) a.out.push({ source: s.source, where: `${path} > ${s.where}` });
        break;
      case "background":
      case "text":
      case "debug":
      case "light":
        break;
    }
  }
}

function pictureShaders(v: PictureVersion): readonly FoundShader[] {
  const hit = memo.get(v);
  if (hit !== undefined) return hit;
  const out: FoundShader[] = [];
  scan(v.children, { path: "", out });
  memo.set(v, out);
  return out;
}

/** Every shader effect in `scene`, with the node path of its group or shape. */
export function sceneShaders(scene: Scene): FoundShader[] {
  const out: FoundShader[] = [];
  scan(scene.children, { path: "", out });
  return out;
}
