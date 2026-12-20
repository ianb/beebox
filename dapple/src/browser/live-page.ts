import type { FigurePresentation } from "./sketch-types.js";
// The live page (`cli page`): a nav of figures, the chosen one mounted with its
// param panel, a frames-per-second readout from the surface's presents, one
// fixed-height line of what new symbol versions cost, and every error kept on
// screen until reload. page-build.ts writes an entry that imports the figures
// and calls `livePage`. Script added to the page drives the figure through
// `exposeFigure`'s handle.
import { mountFigure } from "./mount.js";
import { SvgSurface } from "./scene/svg-surface.js";
import type { MountHandle, SceneFigure } from "./mount.js";

/** What page script may call on a live page's figure: `mountFigure`'s own `setParam` and `press`. */
export type PageFigure = Readonly<Pick<MountHandle, "setParam" | "press">>;

/** The bubbling event a live page's `.dapple-figure` element dispatches once its `dappleHandle` is set; `detail` is the handle. */
export const HANDLE_READY = "dapple-handle-ready";

/**
 * Put the figure's page handle on its `.dapple-figure` element as `dappleHandle`, then
 * dispatch {@link HANDLE_READY} from it. Both happen as the figure mounts,
 * before it runs: a call made then waits and applies when it starts.
 */
export function exposeFigure(container: HTMLElement, mounted: MountHandle): PageFigure {
  const figure: PageFigure = Object.freeze({ setParam: mounted.setParam, press: mounted.press });
  Object.defineProperty(container, "dappleHandle", { value: figure, enumerable: true });
  container.dispatchEvent(new CustomEvent(HANDLE_READY, { bubbles: true, detail: figure }));
  return figure;
}

/** One figure on the page; `key` is its `?s=` value. */
export interface LivePageEntry {
  readonly key: string;
  readonly label: string;
  readonly module: unknown;
  readonly manifest?: FigurePresentation;
}

/** How many symbol keys the cost line names, most expensive first. */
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
  // How the figure draws: `?renderer=svg` as live SVG (history/2026-12-12-svg-plan.md stage 3).
  const requested = query.get("renderer");
  const waysByName = new Map<string, HTMLAnchorElement>();
  query.set("s", chosen?.key ?? "");
  const ways = document.createElement("span");
  ways.className = "ways";
  for (const [label, renderer] of [
    ["GPU", "gpu"],
    ["SVG", "svg"],
  ] as const) {
    const q = new URLSearchParams(query);
    q.set("renderer", renderer);
    const a = document.createElement("a");
    a.href = `?${q.toString()}`;
    a.textContent = label;
    waysByName.set(renderer, a);
    ways.append(a);
  }
  nav.append(ways);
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
    keep("no figures on this page");
    return;
  }

  let figure: SceneFigure | undefined;
  let failed = false;
  let mounted: MountHandle;
  try {
    mounted = mountFigure(host, {
      module: chosen.module,
      transport: !!chosen.manifest?.presentation?.soundtrack,
      panel: chosen.manifest?.presentation?.panel ?? true,
      costWarnings: true,
      collectSymbolCosts: true,
      // The figure is what the page is for: a figure with keys takes them from the start.
      engage: "page",
      ...(chosen.manifest && { manifest: chosen.manifest }),
      ...((requested === "svg" || requested === "gpu") && { renderer: requested }),
      onError: (e) => {
        failed = true;
        fps.textContent = "stopped";
        keep(`figure failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
      },
      inspect: (f) => {
        figure = f;
        waysByName.get(f.surface instanceof SvgSurface ? "svg" : "gpu")?.setAttribute("aria-current", "page");
      },
    });
  } catch (e) {
    keep(`mount failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    return;
  }
  // mountFigure appended its `.dapple-figure` container to the host.
  const container = host.querySelector(":scope > .dapple-figure");
  if (container instanceof HTMLElement) exposeFigure(container, mounted);
  else keep("no .dapple-figure element to hold the page handle");
  fps.hidden = mounted.accepts?.time === "none";
  let last = { at: performance.now(), presents: 0 };
  setInterval(() => {
    if (figure === undefined || failed) return;
    const now = performance.now();
    const seconds = (now - last.at) / 1000;
    const presents = figure.surface.presents;
    const held = figure.surface instanceof SvgSurface ? figure.surface.held : undefined;
    fps.textContent = mounted.atRest ? "At rest" : mounted.asleepUntil !== undefined ? `Next at tick ${mounted.asleepUntil}` : `${held === undefined ? "" : `${(held.elements / 1000).toFixed(0)}k SVG elements · `}${((presents - last.presents) / seconds).toFixed(1)} frames/s`;
    last = { at: now, presents };
    // symbolCosts() is the cost since the last read; the timer can fire late, so divide by the time that passed.
    const list = figure.surface.symbolCosts();
    const ms = list.reduce((n, c) => n + c.recordMs + c.rasterMs, 0);
    costs.textContent =
      list.length === 0
        ? "new symbols: none"
        : `new symbols: ${(ms / seconds).toFixed(0)} ms/s; ${list
            .slice(0, COST_KEYS)
            .map((c) => `${c.key} ×${String(c.versions)} ${(c.recordMs + c.rasterMs).toFixed(0)} ms`)
            .join(", ")}`;
  }, 1000);
}
