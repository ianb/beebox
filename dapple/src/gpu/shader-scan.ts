// The shader effects a scene uses, for `prepare` to compile before the frame:
// every group's and style's `effects.shader`, inside placed pictures too,
// including versions recorded in earlier frames whose bodies did not run this
// frame. One entry per distinct source (the first place it is found), so a
// picture placed many times, or nested, adds its shaders once. Memoized per
// picture version.
import type { Effects } from "../core/tea.js";
import type { PictureVersion, Scene, SceneNode } from "../scene/nodes.js";
import { nodeName } from "../scene/outline/describe.js";
import type { FoundShader } from "./shader-user.js";
import { shaderUnit } from "./shader-user.js";

const memo = new WeakMap<PictureVersion, readonly FoundShader[]>();

function scan(nodes: readonly SceneNode[], a: { path: string; out: Map<string, FoundShader> }): void {
  for (const [i, n] of nodes.entries()) {
    const name = nodeName(n, i + 1);
    const path = a.path === "" ? name : `${a.path} > ${name}`;
    const add = (e: Effects | undefined): void => {
      const source = e?.shader === undefined ? undefined : shaderUnit(e.shader).source;
      if (source !== undefined && !a.out.has(source)) a.out.set(source, { source, where: path });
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
        if (n.picture.kind === "picture") for (const s of pictureShaders(n.picture)) if (!a.out.has(s.source)) a.out.set(s.source, { source: s.source, where: `${path} > ${s.where}` });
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
  const out = new Map<string, FoundShader>();
  scan(v.children, { path: "", out });
  const found = [...out.values()];
  memo.set(v, found);
  return found;
}

/** Every shader effect in `scene`, with the node path of its group or shape. */
export function sceneShaders(scene: Scene): FoundShader[] {
  const out = new Map<string, FoundShader>();
  scan(scene.children, { path: "", out });
  return [...out.values()];
}
