/**
 * Per-runtime mount harness for figures.
 *
 * A figure's compiled module default-exports a `(lib, { mount, figure }) =>
 * teardown` factory. This component lazily imports the runtime library
 * (p5/three/d3/dapple), hands it to the factory along with a mount
 * element and the figure context, and runs the returned teardown on unmount.
 * The lazy import keeps each runtime in its own Vite chunk and off the SSR
 * path (p5 touches `window` at import time).
 */

import { useEffect, useRef } from "react";
import type { ViewFileHelpers } from "../../hooks/useViewFileHelpers";
import type { FigureParamDecl } from "../../lib/figure-params";
import { wrapDappleLib, type FigureManifest } from "../../lib/figure-dapple";
import { registerFigure, type DappleMount, type MountedFigure } from "../../lib/figure-point/registry";
import type { ReportActivity } from "@core/chat/card-activity.js";

export type FigureRuntime = "p5js" | "three" | "d3" | "dapple";

/**
 * Optional cleanup returned by a figure's factory — required for runtimes that hold
 * resources (p5 `.remove()`, three RAF + disposal, d3 listeners).
 */
export type FigureTeardown = (() => void) | void;

/** Context handed to every figure's factory. */
export interface FigureContext {
  /** Embed query params, coerced to each param's declared type. */
  params: Record<string, string | number | boolean>;
  /** The card's free-form `data` field. */
  data: Record<string, unknown>;
  /** The card's validated frontmatter. */
  meta: Record<string, unknown>;
  /**
   * Read-only box file helpers. Figures cannot write, commit or call
   * connected services; a figure that must save lives inside a view.
   */
  file: FigureFileHelpers;
}

/** The read half of the views' file helpers: what a figure may use. */
export type FigureFileHelpers = Pick<ViewFileHelpers, "readFile" | "fileUrl" | "imageUrl">;

/** Pick the read helpers, so the figure object never carries a write function. */
export function figureFileHelpers(helpers: ViewFileHelpers): FigureFileHelpers {
  return { readFile: helpers.readFile, fileUrl: helpers.fileUrl, imageUrl: helpers.imageUrl };
}

/**
 * The default export of a figure's compiled entry module. The library is the
 * prominent first argument (a factory thinks "p5 + where to draw"); the mount
 * element and figure context travel together in a second object argument (the
 * codebase caps positional params at two).
 */
export type FigureSketch = (
  lib: unknown,
  ctx: { mount: HTMLElement; figure: FigureContext },
) => FigureTeardown;

/**
 * Lazily load the runtime library a figure's factory is handed as `lib`. Each `import()`
 * becomes its own Vite chunk, loaded only when a figure of that runtime first
 * renders. p5 hands over its default-exported constructor; three and d3 hand
 * over their module namespace (`new lib.Scene()`, `lib.select(mount)`);
 * dapple hands over its browser-API namespace (`lib.mountFigure(...)` —
 * a linked workspace subpath Vite serves as source, see vite.config.ts
 * `optimizeDeps`) plus its stylesheet (real CSS import, not a runtime <style>,
 * so the prod CSP's style-src stays clean).
 */
async function loadRuntimeLib(runtime: FigureRuntime, harness: DappleHarness): Promise<unknown> {
  if (runtime === "p5js") {
    const mod = await import("p5");
    return mod.default;
  }
  if (runtime === "three") {
    return import("three");
  }
  if (runtime === "dapple") {
    await import("@ianb/dapple/browser/figure.css");
    // attachFigure takes the device options mountFigure's wrapper drops; a box figure has no use for it.
    const { attachFigure: _attachFigure, ...lib } = await import("@ianb/dapple/browser");
    // A dev build logs cost warnings (ticks whose work passes dapple's budgets); a deployed one does not.
    return wrapDappleLib(lib, { ...harness, costWarnings: import.meta.env.DEV });
  }
  return import("d3");
}

/** What the dapple `mountFigure` wrapper adds for this figure (`lib/figure-dapple.ts`). */
interface DappleHarness {
  declared: readonly FigureParamDecl[];
  /** The entry's module namespace (dapple): its named exports are the mounted figure. */
  module: unknown;
  /** The figure's manifest (dapple), when it has one. */
  manifest?: FigureManifest;
  report?: ReportActivity;
  onError: (error: unknown) => void;
  onMount: (mounted: DappleMount) => void;
}

/** The mount's fit rules (see the comment at the render): a dapple figure's own svg layers are left alone. */
const DAPPLE_MOUNT_CLASS = "bbx-figure-mount w-full [&_canvas]:!max-w-full [&_canvas]:!h-auto [&_input]:!max-w-full";
const MOUNT_CLASS = `${DAPPLE_MOUNT_CLASS} [&_svg]:!max-w-full [&_svg]:!h-auto`;

interface FigureMountProps {
  runtime: FigureRuntime;
  sketch: FigureSketch;
  figure: FigureContext;
  /** Hears a failure: the runtime did not load, the factory threw, or (dapple) the figure failed after mount. */
  onError: (error: unknown) => void;
  /** The card's declared `params:`, checked against a dapple module's own. Default none. */
  declaredParams?: readonly FigureParamDecl[];
  /** Logs this figure's actions (a no-op outside the companion pane). */
  report?: ReportActivity;
  /** The entry's module namespace: a dapple figure mounts its named exports. */
  module?: unknown;
  /** A dapple figure's manifest (`dapple.json`), when it has one. */
  manifest?: FigureManifest;
  /** What select mode says about this figure when a person presses on it; without one, it is not selectable. */
  identity?: FigureIdentity;
}

export type FigureIdentity = Pick<MountedFigure, "card" | "name" | "embed" | "host">;

export function FigureMount({ runtime, sketch, figure, onError, declaredParams, report, module, manifest, identity }: FigureMountProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  // Hold the latest figure context in a ref so the mount effect can read it at
  // mount time without taking it as a dependency — rebuilding the context object
  // each render must not remount the figure. (Embed-param changes will remount
  // deliberately, via Track 4.) The ref is updated in an effect, never during
  // render.
  const figureRef = useRef(figure);
  useEffect(() => {
    figureRef.current = figure;
  }, [figure]);
  // Same pattern for the mount-time harness inputs: a new reporter or param
  // list identity must not remount the figure. The reporter is called through
  // the ref, so a re-bound reporter takes effect without a remount. A new
  // module or manifest arrives with a new `sketch` (one import), which remounts.
  const harnessRef = useRef({ declaredParams, report, module, manifest });
  const mountsRef = useRef<DappleMount[]>([]);
  useEffect(() => {
    const el = mountRef.current;
    if (el === null || identity === undefined) return;
    return registerFigure(el, { ...identity, runtime, get mounts() { return mountsRef.current; } });
  }, [identity, runtime]);
  useEffect(() => {
    harnessRef.current = { declaredParams, report, module, manifest };
  }, [declaredParams, report, module, manifest]);

  useEffect(() => {
    const el = mountRef.current;
    if (el === null) return;
    let teardown: FigureTeardown;
    // A plain boolean would get narrowed to its literal `false` at the read
    // sites below — TS's flow analysis can't see that the cleanup closure
    // (a separate function) may flip it before the async load resolves. A
    // mutable object property isn't narrowed the same way, which also keeps
    // the check honest for readers.
    const state = { cancelled: false };
    const mounts: DappleMount[] = [];
    mountsRef.current = mounts;
    const fail = (error: unknown): void => {
      if (!state.cancelled) onError(error);
    };

    void (async () => {
      try {
        const { declaredParams: declared, report: reporter, module: entryModule, manifest: entryManifest } = harnessRef.current;
        const lib = await loadRuntimeLib(runtime, {
          declared: declared ?? [],
          module: entryModule,
          ...(entryManifest === undefined ? {} : { manifest: entryManifest }),
          ...(reporter !== undefined ? { report: (...args: Parameters<ReportActivity>) => { harnessRef.current.report?.(...args); } } : {}),
          onError: fail,
          onMount: (mounted) => { mounts.push(mounted); },
        });
        if (state.cancelled) return;
        teardown = sketch(lib, { mount: el, figure: figureRef.current });
        // Legacy backstop: an <svg> without a viewBox *crops* instead of
        // scaling under the CSS max-width below, so patch one in from its
        // width/height attributes. New sketches (d3 guidance) carry their own
        // viewBox already, so this only fires for older, fixed-size sketches.
        // A dapple figure's SVG layers are dapple's own, sized by dapple.
        const unsized = runtime === "dapple" ? [] : el.querySelectorAll("svg:not([viewBox])");
        for (const svg of unsized) {
          const w = Number(svg.getAttribute("width"));
          const h = Number(svg.getAttribute("height"));
          if (w > 0 && h > 0) svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
        }
      } catch (e) {
        fail(e);
      }
    })();

    return () => {
      state.cancelled = true;
      mounts.length = 0;
      if (typeof teardown === "function") {
        try {
          teardown();
        } catch (e) {
          // A failing teardown must not crash the unmount; log so a resource
          // leak is visible rather than silent.
          console.error("figure teardown failed", e);
        }
      }
      // Clear anything the sketch appended so a remount (including StrictMode's
      // dev double-invoke) starts from a clean element.
      el.replaceChildren();
    };
  }, [runtime, sketch, onError]);

  // max-width/height:auto caps any descendant canvas/svg/input at the mount's
  // width while preserving intrinsic aspect ratio, so a fixed-size sketch
  // scales down instead of overflowing its column. Not an svg inside a dapple
  // figure: dapple's SVG renderer stretches its layers over the canvas
  // (`height: 100%`), which `height: auto` would undo. The `!` (important) is
  // load-bearing: p5 writes inline `width`/`height` styles on its canvas, and
  // plain classes lose to those — height would stay fixed while max-width
  // shrank the canvas, distorting the aspect ratio. Safe for p5 interactions:
  // p5 2.3.0's `_updatePointerCoords` divides pointer coordinates by
  // `canvas.scrollWidth / this.width`, compensating for CSS scaling — re-
  // verify this on any p5 major bump.
  return (
    <div
      ref={mountRef}
      className={runtime === "dapple" ? DAPPLE_MOUNT_CLASS : MOUNT_CLASS}
    />
  );
}
