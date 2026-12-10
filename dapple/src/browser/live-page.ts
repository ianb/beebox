// The live page (`cli page`): a nav of sketches, the chosen one mounted with its
// param panel, a frames-per-second readout from the surface's presents, one
// fixed-height line of what new picture versions cost, and every error kept on
// screen until reload. page-build.ts writes an entry that imports the sketches
// and calls `livePage`. Script added to the page drives the figure through
// `exposeFigure`'s handle.
import { mountSketch } from "./mount.js";
import type { MountedSketch, SceneFigure } from "./mount.js";

/** What page script may call on a live page's figure: `mountSketch`'s own `setParam` and `trigger`. */
export type PageFigure = Readonly<Pick<MountedSketch, "setParam" | "trigger">>;

/** The bubbling event a live page's `.dapple-figure` element dispatches once its `figure` is set; `detail` is the handle. */
export const FIGURE_READY = "dapple-figure-ready";

/**
 * Put the figure's page handle on its `.dapple-figure` element as `figure`, then
 * dispatch {@link FIGURE_READY} from it. Both happen as the figure mounts,
 * before it runs: a call made then waits and applies when it starts.
 */
export function exposeFigure(container: HTMLElement, mounted: MountedSketch): PageFigure {
  const figure: PageFigure = Object.freeze({ setParam: mounted.setParam, trigger: mounted.trigger });
  Object.defineProperty(container, "figure", { value: figure, enumerable: true });
  container.dispatchEvent(new CustomEvent(FIGURE_READY, { bubbles: true, detail: figure }));
  return figure;
}

/** One sketch on the page; `key` is its `?s=` value. */
export interface LivePageEntry {
  readonly key: string;
  readonly label: string;
  readonly module: unknown;
}

/** How many picture keys the cost line names, most expensive first. */
const COST_KEYS = 3;

export function livePage(entries: readonly LivePageEntry[]): void {
  const query = new URLSearchParams(location.search);
  const chosen = entries.find((e) => e.key === query.get("s")) ?? entries[0];
  const nav = document.createElement("nav");
  for (const entry of entries) {
    query.set("s", entry.key);
    const a = document.createElement("a");
    a.href = `?${query.toString()}`;
    a.textContent = entry.label;
    if (entry === chosen) a.setAttribute("aria-current", "page");
    nav.append(a);
  }
  const fps = document.createElement("span");
  fps.className = "fps";
  fps.textContent = "starting…";
  const costs = document.createElement("div");
  costs.className = "costs";
  const errors = document.createElement("ul");
  errors.className = "errors";
  const host = document.createElement("main");
  nav.append(fps);
  document.body.append(nav, costs, errors, host);

  const keep = (what: string): void => {
    const li = document.createElement("li");
    li.textContent = what;
    errors.append(li);
  };
  addEventListener("error", (e) => keep(`error: ${e.message}`));
  addEventListener("unhandledrejection", (e) => keep(`unhandled rejection: ${String(e.reason)}`));
  if (chosen === undefined) {
    keep("no sketches on this page");
    return;
  }

  let figure: SceneFigure | undefined;
  let failed = false;
  let mounted: MountedSketch;
  try {
    mounted = mountSketch(host, {
      module: chosen.module,
      panel: true,
      costWarnings: true,
      // The figure is what the page is for: a sketch with keys takes them from the start.
      engage: "page",
      onError: (e) => {
        failed = true;
        fps.textContent = "stopped";
        keep(`figure failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
      },
      inspect: (f) => {
        figure = f;
      },
    });
  } catch (e) {
    keep(`mount failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    return;
  }
  // mountSketch appended its `.dapple-figure` container to the host.
  const container = host.querySelector(":scope > .dapple-figure");
  if (container instanceof HTMLElement) exposeFigure(container, mounted);
  else keep("no .dapple-figure element to hold the page handle");
  let last = { at: performance.now(), presents: 0 };
  setInterval(() => {
    if (figure === undefined || failed) return;
    const now = performance.now();
    const seconds = (now - last.at) / 1000;
    const presents = figure.surface.presents;
    fps.textContent = `${((presents - last.presents) / seconds).toFixed(1)} frames/s`;
    last = { at: now, presents };
    // pictureCosts() is the cost since the last read; the timer can fire late, so divide by the time that passed.
    const list = figure.surface.pictureCosts().toSorted((a, b) => b.recordMs + b.rasterMs - (a.recordMs + a.rasterMs));
    const ms = list.reduce((n, c) => n + c.recordMs + c.rasterMs, 0);
    costs.textContent =
      list.length === 0
        ? "new pictures: none"
        : `new pictures: ${(ms / seconds).toFixed(0)} ms/s; ${list
            .slice(0, COST_KEYS)
            .map((c) => `${c.key} ×${String(c.versions)} ${(c.recordMs + c.rasterMs).toFixed(0)} ms`)
            .join(", ")}`;
  }, 1000);
}
