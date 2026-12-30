/**
 * FileView — unified file viewer shell.
 *
 * One component for every place a file is shown: inline in chat, in the
 * chat companion pane, in the browse detail panel, and on the full card
 * view page. Chooses the highest-priority registered renderer for the file
 * and offers a toggle between alternates.
 *
 * Responsibilities:
 *  - Load data for the file: card XML/element for .card files via tRPC;
 *    raw text content for other files via /api/files/*. Binary files
 *    (images, audio, etc.) and directories are passed through without
 *    loading content — their renderer handles the fetch.
 *  - Pick the active renderer from getRenderers() and render it.
 *  - Apply mode-specific chrome:
 *     - "chat"      — compact chat-header (name, path, open-in-new-tab),
 *                     max-height, scrollable, bordered.
 *     - "companion" — no extra chrome (the surrounding companion pane
 *                     provides its own header).
 *     - "embed"     — frameless, inside another card's body.
 *     - "strip"     — frameless, in the conversation strip; `StripFileView`.
 */

import { ThemedFileCard } from "../themes/ThemedFileCard/view/ThemedFileCard";
import { useVisibleCardSelectionSink, selectionReceiver } from "../chat/everywhere/card-context/context";
import { useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useParams } from "@tanstack/react-router";
import { cardTitle } from "../../lib/card-title";
import { useFileData, isCardPath, isMarkdownPath, isPlaintextPath, isMissingCardFailure } from "../file-view-data";
import type { LoadFailure } from "../../lib/file-load-state";
import { withBase } from "../../api";
import { getRenderers, type FileData, type FileRenderer } from "../../file-type-registry";
import { rendererDisplayLabel } from "../../lib/renderer-display-label";
import { toDisplayPath } from "@shared/display-path";
import { SelectionCapture, type CapturedSelection } from "../SelectionCapture";
import { HostViewProvider } from "../../lib/embed-host";
import { Pre } from "../ui/Pre";
import { Button } from "../ui/Button";
import { ActiveFileRenderer } from "./ActiveFileRenderer";
import { cardRenderers, chooseRenderer, type MissingView } from "./view-choice";
import { useCardViews } from "../../lib/view-bindings";
import { ExternalIconLink } from "../ui/ExternalIconLink";
import { OpenInPanelButton } from "../ui/OpenInPanelButton";
import { CardActions } from "../card-actions/CardActions";
import { MissingCardState } from "../card-actions/MissingCardState";
import { FileStaleNotice } from "./FileStaleNotice";
import { FileNoticeBar } from "./FileNoticeBar";
import { Badge } from "../ui/Badge";
import { isInTrash } from "@shared/trash-path";
import { CardTodos } from "../todo/CardTodos";
import { TodoActionsProvider } from "../todo/TodoActionsProvider";
import { isFrameless, type FileViewProps } from "../file-view-types";
import { StripFileView } from "./StripFileView";
import type { ViewTarget } from "../../lib/view-url";
import type { InlineRenderOptions } from "../../lib/view-host";
import { FRAGMENT_ROOT_ATTRIBUTE } from "../../lib/fragment-target";
import { useFragmentJump } from "../../hooks/useFragmentJump";
import { RuntimeLintViewScope } from "../../lib/runtime-lint/watched-content";
import { usePointSelection } from "../point-selection-context";
import { PendingFileView } from "./PendingFileView";
import { useCardActivityReporter } from "../../lib/activity/scope";

export type { FileViewMode } from "../file-view-types";

/* ---------- chrome helpers ---------- */

function RendererToggle({ renderers, active, onSelect, compact, path }: {
  renderers: FileRenderer[];
  active: FileRenderer;
  onSelect: (name: string) => void;
  compact?: boolean;
  path: string;
}) {
  if (renderers.length < 2) return null;
  // Sorted by descending priority (getRenderers): "Card" (30) leads only when no type-specific (100) renderer is registered.
  const hasTypeSpecificRenderer = renderers[0]?.name !== "Card";
  return (
    <div className={`flex gap-1 bg-warm-100 rounded-lg ${compact ? "p-0.5" : "p-1"}`}>
      {renderers.map(r => (
        <button type="button"
          key={r.name}
          onClick={() => onSelect(r.name)}
          className={`${compact ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm"} rounded ${
            r === active ? "bg-white shadow text-warm-900" : "text-warm-700 hover:text-warm-900"
          }`}
        >
          {rendererDisplayLabel({ registeredName: r.view?.name ?? r.name, filePath: path, hasTypeSpecificRenderer })}
        </button>
      ))}
    </div>
  );
}

/** Chat-mode header: name + full path (truncated, hover for full), open-in-sidebar + open-in-browse icons. */
function ChatHeader({
  target, title, detail, renderers, active, onSelect, onOpenInPanel, onTrashed,
}: {
  target: ViewTarget;
  /** The card's header title (`cardTitle`). */
  title: string;
  /** The card type's summary line (`card.get` `detail`), under the title. */
  detail: string | undefined;
  renderers: FileRenderer[];
  active: FileRenderer;
  onSelect: (name: string) => void;
  onOpenInPanel?: () => void; onTrashed?: (() => void) | undefined;
}) {
  const { path } = target;
  const { boxSlug } = useParams({ strict: false });
  const browseHref = withBase(`/${boxSlug}/browse/${path}`);
  return (
    <div className="flex-shrink-0 flex items-center gap-2 px-3 py-2 border-b border-warm-300 bg-warm-50">
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{title}</div>
        {detail === undefined ? null : <div className="text-xs text-warm-700 truncate" title={detail}>{detail}</div>}
        <div className="text-xs text-warm-700 truncate" title={toDisplayPath(path)}>{toDisplayPath(path)}</div>
      </div>
      <RendererToggle renderers={renderers} active={active} onSelect={onSelect} compact path={path} />
      <CardActions target={target} onTrashed={onTrashed} />
      {onOpenInPanel ? (
        <OpenInPanelButton onClick={onOpenInPanel} label="Open in sidebar" size="sm" />
      ) : null}
      <ExternalIconLink href={browseHref} label="Open in browse view (new tab)" size="sm" />
    </div>
  );
}

/**
 * The hard-failure state: nothing loaded, and the failure is not a missing
 * card. It offers the same Try again the stale marker does — a card opened
 * while the box is restarting has no previous body to fall back on, and
 * reloading the whole page should not be the only way forward.
 */
function FileErrorState({ path, failure, onRetry }: { path: string; failure: LoadFailure; onRetry: () => void }) {
  return (
    <div className="p-4 text-danger-dark">
      <p className="font-medium">{failure.headline}</p>
      <p className="text-sm mt-1">Could not load {toDisplayPath(path)}.</p>
      <div className="mt-1"><Pre size="sm" error>{failure.detail}</Pre></div>
      <div className="mt-2"><Button intent="secondary" size="sm" onClick={onRetry}>Try again</Button></div>
    </div>
  );
}

function selectedTarget({ path, viewer, params, viewState }: {
  path: string;
  viewer: string | null;
  params?: Record<string, string>;
  viewState?: ViewTarget["viewState"];
}): ViewTarget {
  return { path, viewer, params: params ?? {}, viewState: viewState ?? null };
}

function usesThemeSurface(path: string): boolean {
  return isCardPath(path) || isMarkdownPath(path) || isPlaintextPath(path);
}

function useMovedCardRecovery({
  path, recovery, onMoved, hasData,
}: { path: string; recovery: { path: string } | null; onMoved: ((path: string) => void) | undefined; hasData: boolean }): boolean {
  const handledMoveRef = useRef<string | null>(null);
  useEffect(() => {
    if (recovery === null || onMoved === undefined) return;
    const moveKey = `${path}\0${recovery.path}`;
    if (handledMoveRef.current === moveKey) return;
    handledMoveRef.current = moveKey;
    onMoved(recovery.path);
  }, [onMoved, path, recovery]);
  return recovery !== null && onMoved !== undefined && !hasData;
}

function pendingFileViewLabel({ loading, followingMove }: { loading: boolean; followingMove: boolean }): string | null {
  if (loading) return "Loading…";
  if (followingMove) return "Following moved card…";
  return null;
}

/** The text a view renders and search indexed: a card's body, else a file's content. */
function fragmentSource(data: FileData | null): string | null {
  if (data === null) return null;
  return data.body ?? data.content ?? null;
}

/**
 * The fragment root scopes section lookup to this view (`lib/fragment-target.ts`):
 * an embedded card's headings sit under the embed's own root, not the host's.
 */
function fragmentRootFor({ mode, workspacePdf, onRoot }: {
  mode: FileViewProps["mode"]; workspacePdf: boolean | undefined; onRoot: (element: HTMLDivElement | null) => void;
}, content: ReactNode): ReactNode {
  const attribute = { [FRAGMENT_ROOT_ATTRIBUTE]: "" };
  if (mode !== undefined && isFrameless(mode)) return <div {...attribute} className="contents">{content}</div>;
  return <div ref={onRoot} {...attribute} className={workspacePdf ? "h-full" : undefined}>{content}</div>;
}

function MissingViewNotice({ missing }: { missing: MissingView | null }) {
  if (missing === null) return null;
  return (
    <div role="status" className="flex-shrink-0 px-3 py-1.5 border-b border-accent/30 bg-accent-50 text-xs text-warm-700 print:hidden">
      There is no view called {missing.name} for this card. It has: {missing.known.join(", ")}.
    </div>
  );
}

/**
 * One-line markers above the body: a file in the trash (an open card follows
 * its file there), a stale load, a view the card does not have, a section that could not be found. Always the same shape, so the body keeps its place in the tree, and
 * stays mounted, while a marker comes and goes.
 */
export function withBodyNotices({ inTrash, stale, onRefresh, sectionMissed, missingView }: {
  inTrash: boolean; missingView: MissingView | null;
  stale: LoadFailure | null; onRefresh: () => void; sectionMissed: boolean;
}, content: ReactNode): ReactNode {
  return (
    <>
      {inTrash ? <FileNoticeBar><span role="status"><Badge tone="warning">In the trash</Badge></span></FileNoticeBar> : null}
      {stale === null ? null : <FileStaleNotice failure={stale} onRefresh={onRefresh} />}
      <MissingViewNotice missing={missingView} />
      {sectionMissed ? (
        <div role="status" className="flex-shrink-0 px-3 py-1.5 border-b border-accent/30 bg-accent-50 text-xs text-warm-700 print:hidden">
          Couldn't find that section in this card.
        </div>
      ) : null}
      {content}
    </>
  );
}

/* ---------- main component ---------- */

/**
 * A card's todo summary sits above whichever renderer is active, core or box view; an embed has no chrome for it.
 * The todos inside get their tick and "+ to chat" actions here too (an embed inherits its host's).
 */
/** The `caption` prop for an inline render's options (none when no caption was given). */
function captionProp(opts: InlineRenderOptions | undefined): { caption?: string } {
  return opts?.caption === undefined ? {} : { caption: opts.caption };
}

function withCardTodos({ mode, path, onAddSelection }: { mode: FileViewProps["mode"]; path: string; onAddSelection: FileViewProps["onAddSelection"] }, content: ReactNode): ReactNode {
  if ((mode !== undefined && isFrameless(mode)) || !isCardPath(path)) return content;
  return <TodoActionsProvider onAddSelection={onAddSelection}><CardTodos path={path}>{content}</CardTodos></TodoActionsProvider>;
}

function captureFileContent({ enabled, source, onCapture, rendered, workspacePdf, pointMode, onExitPointMode }: {
  enabled: boolean; source: string; onCapture: (selection: CapturedSelection) => void;
  rendered: ReactNode; workspacePdf: boolean | undefined;
  pointMode: boolean; onExitPointMode: (() => void) | undefined;
}) {
  return enabled ? <SelectionCapture source={source} onCapture={onCapture} pointMode={pointMode} onExitPointMode={onExitPointMode} className={workspacePdf ? "h-full" : undefined}>{rendered}</SelectionCapture> : rendered;
}

/**
 * One file's view. Its runtime-lint view scope lives exactly as long as the
 * view, so content replaced inside it is reported and navigation is not
 * (`lib/runtime-lint/watched-content.tsx`).
 */
export function FileView(props: FileViewProps) {
  const globalPoint = usePointSelection();
  const pointMode = !props.workspacePdf && (props.pointMode === true || globalPoint?.active === true);
  const onExitPointMode = props.onExitPointMode ?? (globalPoint ? () => globalPoint.setActive(false) : undefined);
  if (props.mode === "strip") {
    const { onNavigate } = props;
    return <RuntimeLintViewScope><HostViewProvider path={props.path}><StripFileView path={props.path} onNavigate={onNavigate}
      renderInline={(target, opts) => <FileView path={target.path} mode="embed" rendererName={target.viewer} params={target.params} viewState={target.viewState} onNavigate={onNavigate} {...captionProp(opts)} />} /></HostViewProvider></RuntimeLintViewScope>;
  }
  return <RuntimeLintViewScope><HostViewProvider path={props.path}><FileViewContent {...props} pointMode={pointMode} onExitPointMode={onExitPointMode} /></HostViewProvider></RuntimeLintViewScope>;
}

function FileViewContent({ path, mode: modeProp, workspacePdf, rendererName, onSelectRenderer, onNavigate, onMoved, onAddSelection: suppliedAddSelection, pointMode, onExitPointMode, onOpenInPanel, params, viewState: ownedViewState, canPushViewState: canPushArg, onViewStateChange: ownedStateChange, caption, onClose, fragment }: FileViewProps) {
  const mode = modeProp ?? "companion";
  const [userSelection, setUserSelection] = useState<{ path: string; name: string | null } | null>(null);
  const visibleSelectionSink = useVisibleCardSelectionSink();
  const onAddSelection = selectionReceiver(suppliedAddSelection, isFrameless(mode) ? undefined : visibleSelectionSink);
  const { data, loading, error, stale, recovery, refresh } = useFileData(path, { recoverMoved: onMoved !== undefined });
  const followingMove = useMovedCardRecovery({ path, recovery, onMoved, hasData: data !== null });
  // Any renderer of the body gets section jumps: the hook resolves against the
  // DOM this view renders (`lib/fragment-target.ts`). Embeds never jump.
  const [fragmentRoot, setFragmentRoot] = useState<HTMLDivElement | null>(null);
  const sectionMissed = useFragmentJump({ root: fragmentRoot, fragment: isFrameless(mode) ? undefined : fragment, source: fragmentSource(data), path });

  const source = path.startsWith("/") ? path : `/${path}`;
  const handleCapture = useCallback((selection: CapturedSelection) => {
    onAddSelection?.({ ref: source, ...selection });
  }, [onAddSelection, source]);

  const reportActivity = useCardActivityReporter(path);
  const selectForPath = useCallback((name: string | null) => {
    // Switching how the same card is viewed (Sandbox/Card Tree/XML/…) is an
    // "explored" action. Logged only in the companion pane.
    reportActivity("explored", name === null ? "using preferred view" : `viewing as ${name}`);
    if (onSelectRenderer) {
      onSelectRenderer(name);
      return;
    }
    setUserSelection({ path, name });
  }, [onSelectRenderer, path, reportActivity]);

  const views = useCardViews(data?.type);
  const renderers: FileRenderer[] = useMemo(() => {
    return data ? cardRenderers(views, getRenderers(path, data)) : [];
  }, [path, data, views]);

  const pendingLabel = pendingFileViewLabel({ loading, followingMove });
  if (pendingLabel !== null) return <PendingFileView label={pendingLabel} />;
  // A missing card is not an error state: it falls through to MissingCardState,
  // which offers to create or close it.
  if (error !== null && !isMissingCardFailure(path, error)) return <FileErrorState path={path} failure={error} onRetry={refresh} />;
  if (!data) return isCardPath(path) ? <MissingCardState path={path} onClose={onClose} /> : <div className="p-4 text-warm-700">File not found: {toDisplayPath(path)}</div>;

  const hasUserSelection = userSelection?.path === path;
  const requested = hasUserSelection ? userSelection.name : rendererName ?? null;
  const { active, missing: missingView } = chooseRenderer(renderers, { requested, listed: views !== null });

  if (!active) {
    return <div className="p-4 text-warm-700">No renderer available for this file.</div>;
  }
  const target = selectedTarget({ path, viewer: requested, params, viewState: ownedViewState });

  const rendered = (
    <ActiveFileRenderer
      active={active} binding={active.view ?? null} data={data} path={path} mode={mode} workspacePdf={workspacePdf}
      params={params} viewState={ownedViewState} canPushViewState={canPushArg}
      {...(ownedStateChange !== undefined ? { onViewStateChange: ownedStateChange } : {})}
      onNavigate={onNavigate} caption={caption}
      renderInline={(inlineTarget, opts) => (
        <FileView
          path={inlineTarget.path}
          mode="embed"
          rendererName={inlineTarget.viewer}
          params={inlineTarget.params}
          viewState={inlineTarget.viewState}
          onNavigate={onNavigate}
          onAddSelection={onAddSelection}
          {...captionProp(opts)}
        />
      )}
    />
  );
  const selectable = captureFileContent({ enabled: onAddSelection !== undefined, source, onCapture: handleCapture, rendered, workspacePdf, pointMode: pointMode === true, onExitPointMode });
  const captured = fragmentRootFor({ mode, workspacePdf, onRoot: setFragmentRoot }, withCardTodos({ mode, path: data.path, onAddSelection }, selectable));
  // The markers ride with the body rather than with each mode's chrome, so a
  // card reports the same state wherever it renders — in chat, in the sidecar,
  // and on its own page.
  const body = withBodyNotices({ inTrash: isInTrash(path), stale, onRefresh: refresh, sectionMissed, missingView }, captured);

  if (isFrameless(mode)) {
    // Frameless: just the renderer output, no header/toggle/border. For figures
    // and other media embedded inline in a card body via `![](view:…)`. No
    // stale marker either — an embed has no chrome to carry one, and the card
    // that hosts it reports its own staleness.
    return <><MissingViewNotice missing={missingView} />{captured}</>;
  }

  if (usesThemeSurface(path)) {
    return <ThemedFileCard key={path} data={data} mode={mode} renderers={renderers}
      active={active} target={target} hasExplicitView={requested !== null} onSelect={selectForPath} onNavigate={onNavigate}
      onClose={onClose} onOpenInPanel={onOpenInPanel}>{body}</ThemedFileCard>;
  }

  if (mode === "chat") {
    return (
      <div className="border rounded-lg overflow-hidden bg-white">
        <ChatHeader target={target} title={cardTitle(data)} detail={data.detail} renderers={renderers} active={active} onSelect={selectForPath} onOpenInPanel={onOpenInPanel} onTrashed={onClose} />
        <div className="max-h-96 overflow-auto">{body}</div>
      </div>
    );
  }


  if (workspacePdf) return <div className="h-full min-h-0">{body}</div>;
  // The surrounding companion panel provides the path header. Column flex
  // lets a PDF fill the pane while taller renderers scroll in the pane.
  return (
    <div className="flex flex-col min-h-full">
      {renderers.length > 1 || isCardPath(data.path) ? (
        <div className="flex-shrink-0 flex items-center justify-end gap-1 px-3 py-2 border-b border-warm-200 print:hidden">
          <RendererToggle renderers={renderers} active={active} onSelect={selectForPath} compact path={data.path} />
          {isCardPath(data.path) ? <CardActions target={target} onTrashed={onClose} /> : null}
        </div>
      ) : null}
      <div className="flex-1 min-h-0">{body}</div>
    </div>
  );
}
