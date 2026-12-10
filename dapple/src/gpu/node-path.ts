// The path of the node being lowered (draft section 10), for render errors:
// `group "room" > place picture "citizen" > circle #4`. Lowering keeps one
// name per open node; an error raised inside a node that does not fit the
// renderer becomes a `GpuRenderError` naming the path (the innermost node,
// where it was raised), with the original as its cause.
import type { SceneNode } from "../scene/nodes.js";
import { nodeName } from "../scene/outline/describe.js";
import { GpuRenderError, UnsupportedCallError } from "../scene/errors.js";

/** `error`, raised while lowering the node at `path`, as a render error naming the path; undefined for an error that is not the renderer's or already names one. */
export function atPath(error: unknown, path: readonly string[]): GpuRenderError | undefined {
  if (path.length === 0) return undefined;
  const where = path.join(" > ");
  if (error instanceof GpuRenderError && error.path === undefined) return new GpuRenderError({ detail: error.message.replace(/^GPU renderer: /, ""), path: where, cause: error });
  if (error instanceof UnsupportedCallError) return new GpuRenderError({ detail: `${error.name}: ${error.message}`, path: where, cause: error });
  return undefined;
}

/** The open nodes while lowering; their names are made only for an error. */
export class NodePath {
  /** Open nodes, and markers (no node) for a part of one, such as a mask's artwork. */
  readonly #open: { readonly n: SceneNode | undefined; readonly index: number | string }[] = [];

  /** The open nodes' sibling indices and part markers, `1.4.mask.2`: with a call or name, a drawing's key across frames. */
  get indices(): string {
    return this.#open.map((o) => o.index).join(".");
  }

  /** Every open placed picture's key, outermost first. */
  get pictures(): string[] {
    return this.#open.flatMap((o) => (o.n?.kind === "place" ? [o.n.picture.key] : []));
  }

  /** The innermost open placed picture's key, if any. */
  get picture(): string | undefined {
    for (let i = this.#open.length - 1; i >= 0; i--) {
      const n = this.#open[i]?.n;
      if (n?.kind === "place") return n.picture.key;
    }
    return undefined;
  }

  /** Lower `lower` as part `tag` of the open node (a mask's artwork beside its body), so its drawings' paths differ. */
  part(tag: string, lower: () => void): void {
    this.#open.push({ n: undefined, index: tag });
    try {
      lower();
    } finally {
      this.#open.pop();
    }
  }

  /** Lower node `n` (sibling `index`, 1-based) with `lower`; an error inside it names the path. */
  inside(n: SceneNode, a: { index: number; lower: () => void }): void {
    this.#open.push({ n, index: a.index });
    try {
      a.lower();
    } catch (error: unknown) {
      const pathed = atPath(error, this.#open.flatMap((o) => (o.n === undefined || typeof o.index === "string" ? [] : [nodeName(o.n, o.index)])));
      if (pathed !== undefined) throw pathed;
      throw error;
    } finally {
      this.#open.pop();
    }
  }
}
