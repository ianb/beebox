/**
 * Figure card renderer — compiles the card's `entry` source and mounts the
 * resulting figure through the per-runtime harness (FigureMount).
 *
 * The card's `entry` (e.g. `attach/figure.ts`) is resolved against the card
 * path, compiled by `/api/figure/module.js`, and dynamically imported. Compile
 * errors arrive as a `figureError` export; a dapple figure's manifest
 * arrives as `bbxFigureManifest`. Runtime/mount errors are
 * caught by the harness and surfaced through this component's notice state
 * (the React error boundary is only a backstop for synchronous render throws).
 * Every state — loading, a notice, the mounted figure — goes in one slot
 * inside `FigureLayout`, so the description and caption always show.
 */

import { useCardActivityReporter } from "../../lib/activity/scope";
import { errorMessage } from "@shared/error-guards";
import { isRecord } from "@shared/is-record";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getApiBase } from "../../api";
import { resolveRelativePath } from "../../lib/view-url";
import { useViewFileHelpers } from "../../hooks/useViewFileHelpers";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { attachDirFor } from "@shared/attach-path";
import { fileChangeAt, fileChangeWithin } from "../../lib/live-refresh";
import { coerceFigureParams, parseDeclaredParams } from "../../lib/figure-params";
import { figureNotice, type FigureManifest, type FigureNotice as NoticeInfo } from "../../lib/figure-dapple";
import { LatestLoad } from "../../lib/latest-load";
import { useEmbeddingView } from "../../lib/embed-host";
import { displayName } from "../../lib/display-name";
import { ViewErrorBoundary } from "../ViewErrorBoundary";
import { Markdown } from "../Markdown/body";
import type { RendererProps } from "../../file-type-registry";
import { StatusMessage } from "../ui/StatusMessage";
import {
  FigureMount,
  figureFileHelpers,
  type FigureContext,
  type FigureRuntime,
  type FigureSketch,
} from "./FigureMount";
import { FigureLayout, FigureNotice } from "./FigureLayout";

/** The compiled entry's namespace: a dapple figure's named exports are its figure, which the wrapper mounts. */
interface FigureModule {
  default?: FigureSketch;
  figureError?: string;
  /** A dapple figure's `dapple.json`, the fields its mount reads. */
  bbxFigureManifest?: FigureManifest;
}

/** The manifest a dapple entry's directory holds (`dapple.json` beside the entry). */
function manifestPathFor(entryPath: string): string {
  const slash = entryPath.lastIndexOf("/");
  return `${slash === -1 ? "" : entryPath.slice(0, slash + 1)}dapple.json`;
}

function parseRuntime(value: unknown): FigureRuntime | null {
  return value === "p5js" || value === "three" || value === "d3" || value === "dapple" ? value : null;
}

/** The notice for a module the route compiled: a compile or type error, or none. */
function moduleNotice(imported: FigureModule): NoticeInfo | null {
  return imported.figureError === undefined ? null : { kind: "error", detail: imported.figureError };
}

export function FigureView({ data, onNavigate, params, mode, caption }: RendererProps) {
  const apiBase = getApiBase();
  const frontmatter = useMemo(() => data.frontmatter ?? {}, [data.frontmatter]);
  const runtime = parseRuntime(frontmatter.runtime);
  const entry = typeof frontmatter.entry === "string" ? frontmatter.entry : "";
  // An `entry` that escapes the box root resolves to null; collapsing it to ""
  // routes it into the existing "missing a valid `entry`" error state below —
  // the figure shows an error instead of compiling some other file.
  const entryPath = entry === "" ? "" : resolveRelativePath(data.path, entry) ?? "";

  // Coerce embed query params against the card's declared `params` contract.
  // Recomputed each render (pure + cheap); a param change reshapes `figure` and
  // remounts the sketch via the FigureMount key below.
  const declared = parseDeclaredParams(frontmatter.params);
  const figureParams = coerceFigureParams(declared, params ?? {});
  const paramsKey = JSON.stringify(figureParams);

  const [mod, setMod] = useState<FigureModule | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<NoticeInfo | null>(null);
  const onFigureError = useCallback((error: unknown) => { setNotice(figureNotice(error)); }, []);
  // Cache-bust suffix for re-imports; bumped per (re)load. Starts at 0 — the
  // first loadModule() writes a real timestamp (Date.now() in render is barred
  // by react-hooks purity).
  const versionRef = useRef(0);
  // Only the latest load sets state: an older one finishing last would run its module beside newer images.
  const loads = useMemo(() => new LatestLoad(), []);

  const loadModule = useCallback(async () => {
    if (entryPath === "") {
      loads.supersede();
      setNotice({ kind: "error", detail: "Figure card is missing a valid `entry` source pointer" });
      setLoading(false);
      return;
    }
    setLoading(true);
    versionRef.current = Date.now();
    const url = `${apiBase}/figure/module.js?path=${encodeURIComponent(entryPath)}&v=${versionRef.current}`;
    // eslint-disable-next-line no-restricted-syntax -- dynamic import of a box-compiled, agent-authored figure module; there is no static type for arbitrary runtime-loaded JS, so this boundary cast is unavoidable.
    await loads.run(async () => await import(/* @vite-ignore */ url) as FigureModule, (outcome) => {
      if (outcome.ok) {
        setMod(outcome.value);
        setNotice(moduleNotice(outcome.value));
      } else setNotice(figureNotice(errorMessage(outcome.error)));
      setLoading(false);
    });
  }, [apiBase, entryPath, loads]);

  // The factory reads the card's fields once, at mount, so an edit to them
  // (`data`, any `meta`) loads again. That also clears an error the old fields caused.
  const fieldsKey = JSON.stringify(frontmatter);
  useEffect(() => {
    void loadModule();
  }, [loadModule, fieldsKey]);

  // Live reload: recompile when the entry source changes on disk, or on a
  // reconnect; for a dapple figure, also when its manifest does. The entry can
  // import helper modules and images, and read data files, from the card's
  // attach scope, so a change to anything there counts too.
  const entryChanged = fileChangeAt(entryPath);
  const manifestChanged = runtime === "dapple" && entryPath !== "" ? fileChangeAt(manifestPathFor(entryPath)) : null;
  const attachChanged = fileChangeWithin(attachDirFor(data.path));
  useLiveRefresh({ when: (event) => entryChanged(event) || attachChanged(event) || manifestChanged?.(event) === true, refresh: () => { void loadModule(); } });

  const fileHelpers = useViewFileHelpers(apiBase);
  const report = useCardActivityReporter(data.path);
  const embeddingView = useEmbeddingView();
  const name = typeof frontmatter.title === "string" && frontmatter.title.trim() !== "" ? frontmatter.title.trim() : displayName(data.path);
  const embed = new URLSearchParams(params).toString();
  // An embed that no view holds is in a chat reply.
  const host = mode === "embed" ? embeddingView : undefined;
  const identity = useMemo(() => ({
    card: data.path.startsWith("/") ? data.path : `/${data.path}`,
    name, embed, host,
  }), [data.path, name, embed, host]);
  // Built inline (not memoized): FigureMount reads it via a ref and remounts on
  // `paramsKey`, so a fresh object identity each render is harmless — and it
  // avoids a stale-deps disable.
  const figure: FigureContext = {
    params: figureParams,
    data: isRecord(frontmatter.data) ? frontmatter.data : {},
    meta: frontmatter,
    file: figureFileHelpers(fileHelpers),
  };

  const sketch = mod?.default;
  let slot: ReactNode;
  if (runtime === null) {
    slot = <FigureNotice notice={{ kind: "error", detail: `Unknown figure runtime: ${String(frontmatter.runtime)}` }} />;
  } else if (notice !== null) {
    slot = <FigureNotice notice={notice} />;
  } else if (loading || mod === null) {
    slot = <StatusMessage busy className="p-4">Loading figure…</StatusMessage>;
  } else if (typeof sketch !== "function") {
    slot = <FigureNotice notice={{ kind: "error", detail: "Figure source has no default export" }} />;
  } else {
    slot = (
      <ViewErrorBoundary onRetry={() => void loadModule()}>
        <FigureMount key={paramsKey} runtime={runtime} sketch={sketch} figure={figure} onError={onFigureError} declaredParams={declared}
          report={report} module={mod} identity={identity} {...(mod.bbxFigureManifest === undefined ? {} : { manifest: mod.bbxFigureManifest })} />
      </ViewErrorBoundary>
    );
  }

  const description = typeof data.body === "string" ? data.body : "";
  return (
    <FigureLayout
      mode={mode}
      caption={caption}
      description={description.trim() !== "" ? <Markdown prose="block" onNavigate={onNavigate} basePath={data.path}>{description}</Markdown> : null}
    >
      {slot}
    </FigureLayout>
  );
}
