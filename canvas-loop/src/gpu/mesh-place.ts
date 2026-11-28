// Spike (GPU-resident geometry): R7 for an opaque, normal placement outside
// any picture's recording, when its version compiles to meshes
// (mesh-compile.ts). Compositing the picture's isolated layer with normal
// blend at full opacity equals drawing its contents onto the target in order
// (source-over is associative), so each mesh run becomes a draw in a mesh job
// composited onto the target, consecutive runs share one job (one pass), and
// the nodes left over are lowered onto the target in their place. Nothing is
// rastered at the placement's scale and nothing is kept per zoom: a new scale
// or translation changes only the transform the draws use.
import type { ColorParser } from "../scene/colors.js";
import type { Box } from "../scene/bounds.js";
import { transformed } from "../scene/bounds.js";
import type { Mat, PictureVersion, PlaceNode, SceneNode } from "../scene/nodes.js";
import type { ClipMask, Item, Job, R } from "./jobs.js";
import { inter, isEmpty, union } from "./jobs.js";
import { clipBox } from "./rings.js";
import { compiledOf } from "./mesh-compile.js";
import type { MeshRun } from "./mesh-compile.js";
import type { MeshDraws } from "./mesh-pass.js";

/** Whether the spike's path is on: `globalThis.__canvasLoopMesh === true` (a sketch or page sets it). */
export const meshOn = (): boolean => Reflect.get(globalThis, "__canvasLoopMesh") === true;

export interface MeshTarget {
  readonly job: Job;
  readonly clip: ClipMask | null;
  readonly visible: R;
}

const outward = (b: Box): R => ({ x0: Math.floor(b.x0) - 1, y0: Math.floor(b.y0) - 1, x1: Math.ceil(b.x1) + 1, y1: Math.ceil(b.y1) + 1 });

export class MeshPlacer {
  readonly #colors: ColorParser;
  /** Shapes drawn from meshes this frame, and placements that took this path. */
  readonly stats = { placements: 0, draws: 0 };

  constructor(colors: ColorParser) {
    this.#colors = colors;
  }

  /** Place `n` from meshes; false when it takes the tile path. `lower` lowers left-over nodes under `m` onto the target. */
  place(...[n, a]: [PlaceNode, { version: PictureVersion; m: Mat; here: MeshTarget; lower: (nodes: readonly SceneNode[]) => void }]): boolean {
    if (n.opacity !== 1 || n.blend !== "normal" || n.erase || n.tint !== undefined || n.multiply !== undefined) return false;
    const { m, here } = a;
    // R7 clips the placement's one composite: split into several clipped items, an edge pixel would be cut twice.
    if (here.clip !== null) return false;
    // Clip boxes are mapped by their corners: axis-aligned placements only, in this spike.
    if (m[1] !== 0 || m[2] !== 0 || m[0] <= 0 || m[3] <= 0) return false;
    const c = compiledOf(a.version, this.#colors);
    if (c === undefined) return false;
    this.stats.placements++;
    for (const s of c.segments) {
      if (s.k === "nodes") a.lower(s.nodes);
      else this.#draw(s.run, { m, here, picture: a.version.key });
    }
    return true;
  }

  #draw(...[run, a]: [MeshRun, { m: Mat; here: MeshTarget; picture: string }]): void {
    const { m, here } = a;
    const ink = transformed(m, run.clip === undefined ? run.box : { x0: Math.max(run.box.x0, run.clip.x0), y0: Math.max(run.box.y0, run.clip.y0), x1: Math.min(run.box.x1, run.clip.x1), y1: Math.min(run.box.y1, run.clip.y1) });
    const rect = inter(outward(ink), here.visible);
    if (isEmpty(clipBox(here.clip, rect))) return;
    this.stats.draws++;
    const items = here.job.items;
    const last = items.at(-1);
    if (last?.k === "layer" && last.clip === here.clip && last.job.mesh !== undefined) {
      last.job.mesh.draws.push({ run, m });
      last.job.rect = union(last.job.rect, rect);
      items[items.length - 1] = { ...last, box: clipBox(here.clip, last.job.rect) };
      return;
    }
    const mesh: MeshDraws = { draws: [{ run, m }] };
    const job: Job = { name: `meshes of "${a.picture}"`, rect, items: [], clips: [], fx: undefined, mesh, picture: a.picture };
    const item: Item = { k: "layer", job, mask: undefined, opacity: 1, mode: 0, erase: false, box: clipBox(here.clip, rect), clip: here.clip };
    items.push(item);
  }
}
