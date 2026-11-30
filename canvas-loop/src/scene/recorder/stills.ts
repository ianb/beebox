// `v.still(name)` (plan:canvas-loop-tiles, Track 1): a declared still as a
// sized picture with key `still:<name>` and no deps, whose body is the still's
// `draw` clipped to its rectangle. The handle defers recording until a
// placement needs it: a placement with `under: true` of a still the host shows
// as an image takes an empty version of the same size instead, and any other
// placement draws it live. Inside a still's `draw` the recorder refuses what a
// still cannot hold (text, names, another still, and, as in any picture body,
// the outputs that are not drawing), and `v.noise` uses seed 0.
import { SketchUsageError } from "../../core/errors.js";
import type { Picture, PlaceOptions, StillDecl, StillsDecl, Vec2, View } from "../../core/tea.js";
import type { PictureVersion, PlaceNode, SceneNode } from "../nodes.js";
import { DEFAULT_PAPER } from "./brush-style.js";
import { recordPicture } from "./picture-calls.js";
import { holdsUnder } from "../stills/under-shape.js";
import type { PictureScope } from "./picture-calls.js";

/** What `v.still` hands back: the still's name and declaration; its version is chosen when it is placed. */
export class StillHandle implements Picture {
  readonly name: string;
  readonly decl: StillDecl;
  /** The recorder's frame it was handed out in; `place` refuses it in another frame. */
  readonly frame: object;
  readonly x = 0;
  readonly y = 0;
  constructor(name: string, a: { decl: StillDecl; frame: object }) {
    this.name = name;
    this.decl = a.decl;
    this.frame = a.frame;
  }
  get width(): number {
    return this.decl.width;
  }
  get height(): number {
    return this.decl.height;
  }
  /** The draft's brand: never read. */
  get pictureBrand(): never {
    throw new SketchUsageError({ detail: "a Picture is opaque: place it with v.place" });
  }
}

/** What the recorder lends the stills: the declarations, the stills the host shows as images, and how to record a body. */
export interface StillDeps {
  readonly decl: StillsDecl | undefined;
  /** Stills the host shows as an image beneath the canvas: their under placement takes an empty version. Read at each placement. */
  readonly images: ReadonlySet<string> | undefined;
  /** The recorder's picture scope, for `v.still`. */
  readonly scope: () => PictureScope;
  readonly view: View;
  /** This frame's nodes in a drawing, not taken (as `v.bounds` reads them). */
  readonly look: (drawing: unknown) => readonly SceneNode[];
}

/** The first name or text in `nodes` (picture bodies included), described, or undefined. */
function heldNameOrText(nodes: readonly SceneNode[]): string | undefined {
  for (const n of nodes) {
    if (n.kind === "text") return `text ${JSON.stringify(n.content.slice(0, 24))}`;
    if ((n.kind === "shape" || n.kind === "at" || n.kind === "group" || n.kind === "place") && n.name !== undefined) return `the name "${n.name}"`;
    const inner = n.kind === "at" || n.kind === "group" || n.kind === "clip" ? n.children : n.kind === "mask" ? [...n.mask, ...n.body] : n.kind === "place" && n.picture.kind === "picture" ? n.picture.children : [];
    const found = heldNameOrText(inner);
    if (found !== undefined) return found;
  }
  return undefined;
}

export class StillTable {
  readonly #d: StillDeps;
  /** Per still: its empty version, one object for the run so a renderer keeps what it made for it. */
  readonly #empty = new Map<string, PictureVersion>();
  /** Each under placement, with its still's name: what the frame's shape check and a host read. */
  readonly #unders = new WeakMap<PlaceNode, string>();
  /** How many still bodies are recording. */
  #body = 0;

  constructor(deps: StillDeps) {
    this.#d = deps;
  }

  /** Inside a still's `draw`. */
  get inBody(): boolean {
    return this.#body > 0;
  }

  /** The still name `under` places beneath the canvas, if `node` is an under placement. */
  readonly under = (node: PlaceNode): string | undefined => this.#unders.get(node);

  /** Refuse `call` inside a still's `draw`. */
  refuse(call: string): void {
    if (this.#body === 0) return;
    const why =
      call === "text"
        ? "the image is drawn with other fonts than the viewer's; draw labels on the canvas, outside the still"
        : call === "textWidth" || call === "textBounds"
          ? "a build measures with other fonts than the viewer's; keep layout that follows text on the canvas"
          : "a still holds only drawing";
    throw new SketchUsageError({ detail: `v.${call} inside a still's draw: ${why}` });
  }

  /** `v.still(name)`: the declared still, deferred until it is placed. */
  handle(name: unknown, frame: object): StillHandle {
    if (this.#body > 0) throw new SketchUsageError({ detail: "v.still inside a still's draw: a still does not hold another still; place both from draw" });
    const decl = typeof name === "string" && this.#d.decl !== undefined && Object.hasOwn(this.#d.decl, name) ? this.#d.decl[name] : undefined;
    if (typeof name !== "string" || decl === undefined) {
      const names = Object.keys(this.#d.decl ?? {});
      const declared = names.length === 0 ? "the sketch declares none (export const stills = { ground: { width, height, draw } })" : `the declared stills are ${names.map((n) => `"${n}"`).join(", ")}`;
      throw new SketchUsageError({ detail: `v.still(${typeof name === "string" ? JSON.stringify(name) : String(name)}): no still is declared with that name; ${declared}` });
    }
    return new StillHandle(name, { decl, frame });
  }

  /**
   * The version `place` draws for `picture`, or undefined when it is not a
   * still (the caller then takes it as any picture). A still's under
   * placement takes the empty version when the host shows it as an image.
   */
  version(picture: unknown, a: { options: PlaceOptions | undefined; frame: object; picture: string | undefined }): PictureVersion | undefined {
    const under = a.options?.under;
    if (under !== undefined && typeof under !== "boolean") throw new SketchUsageError({ detail: `place: under must be true or false, got ${typeof under}` });
    if (!(picture instanceof StillHandle)) {
      if (under === true) throw new SketchUsageError({ detail: "place(…, { under: true }): only a still (v.still) can be placed under the canvas; drop under to place this picture" });
      return undefined;
    }
    if (picture.frame !== a.frame) throw new SketchUsageError({ detail: `place(still "${picture.name}"): this Picture came from an earlier frame; call v.still in each draw and place what it returns` });
    if (under === true && a.picture !== undefined) throw new SketchUsageError({ detail: `place(still "${picture.name}", …, { under: true }) inside the body of ${a.picture}: the under placement is returned from draw itself` });
    if (under === true && this.#d.images?.has(picture.name) === true) return this.#emptyOf(picture);
    return this.#live(picture);
  }

  /** Refuse an under placement in the nodes a picture body returned (one made in draw and captured there included): it is returned from draw itself. */
  refuseUnderIn(nodes: readonly SceneNode[], picture: string): void {
    const found: string[] = [];
    const look = { under: (n: PlaceNode): string | undefined => {
      const still = this.#unders.get(n);
      if (still !== undefined) found.push(still);
      return still;
    }, html: (): boolean => false };
    if (holdsUnder(nodes, look)) throw new SketchUsageError({ detail: `${picture} holds the under placement of still "${found[0] ?? ""}": the under placement is returned from draw itself, not from a picture body` });
  }

  /** `node`, the placement of `picture`, marked when it is an under placement. */
  placed<N extends PlaceNode>(node: N, a: { picture: unknown; options: PlaceOptions | undefined }): N {
    if (a.picture instanceof StillHandle && a.options?.under === true) this.#unders.set(node, a.picture.name);
    return node;
  }

  #emptyOf(still: StillHandle): PictureVersion {
    const known = this.#empty.get(still.name);
    if (known !== undefined) return known;
    const { width, height } = still.decl;
    const empty: PictureVersion = { kind: "picture", key: `still:${still.name}`, sized: true, x: 0, y: 0, width, height, deps: undefined, paper: DEFAULT_PAPER, children: [] };
    this.#empty.set(still.name, empty);
    return empty;
  }

  /** The still drawn live: its `draw` clipped to its rectangle, recorded once as a sized picture and kept as any picture is. */
  #live(still: StillHandle): PictureVersion {
    const { width, height, draw } = still.decl;
    const rect: Vec2[] = [[0, 0], [width, 0], [width, height], [0, height]];
    const view = this.#d.view;
    const body = (): unknown => {
      this.#body++;
      try {
        const drawn = draw(view);
        const held = heldNameOrText(this.#d.look(drawn));
        if (held !== undefined) throw new SketchUsageError({ detail: `still "${still.name}" holds ${held}: a still takes no pointer and holds no text, so its image and its live drawing agree; draw it on the canvas, outside the still` });
        return view.clip(rect, drawn);
      } finally {
        this.#body--;
      }
    };
    const { version } = recordPicture(this.#d.scope(), { options: { key: `still:${still.name}`, width, height }, body, still: true });
    // recordPicture finds and adds only picture versions.
    if (version.kind !== "picture") throw new SketchUsageError({ detail: `still "${still.name}" recorded as ${version.kind}` });
    return version;
  }
}
