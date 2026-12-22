/**
 * The figures mounted on this page, by their mount element: what a click in
 * select mode needs to say which figure it landed in, where that figure is
 * embedded, and what state it is in. `FigureMount` registers each one.
 */
import type { MountHandle } from "@ianb/dapple/browser";

export interface MountedFigure {
  /** The figure card, with a leading "/". */
  card: string;
  /** What a person calls it. */
  name: string;
  runtime: string;
  /** The embed's query string; "" for none. */
  embed: string;
  /** The view that embeds it: a card path, null for a chat reply, undefined when the figure is open on its own. */
  host: string | null | undefined;
  /** What its dapple mounts can say; empty before one mounts and for other runtimes. */
  mounts: DappleMount[];
}

export interface DappleMount {
  handle: Pick<MountHandle, "accepts" | "paused" | "params" | "pointAt" | "recording" | "seed">;
  /** The factory passed a module it built itself, so a headless run sees another. */
  ownModule: boolean;
}

const figures = new WeakMap<Element, MountedFigure>();

export function registerFigure(element: Element, figure: MountedFigure): () => void {
  figures.set(element, figure);
  return () => { if (figures.get(element) === figure) figures.delete(element); };
}

/** The mounted figure `node` is inside, or null. */
export function figureAround(node: EventTarget | null): { element: Element; figure: MountedFigure } | null {
  for (let el = node instanceof Element ? node : null; el !== null; el = el.parentElement) {
    const figure = figures.get(el);
    if (figure !== undefined) return { element: el, figure };
  }
  return null;
}
