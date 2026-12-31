import { useEffect, useState, type ReactNode } from "react";
import { useQuestionCloseLabel } from "../../../questions/question-tab";
import { useParams } from "@tanstack/react-router";
import { VisuallyHidden } from "../../../ui/VisuallyHidden";
import { FileView } from "../../../FileView/view";
import { SidecarTabStrip } from "../SidecarTabStrip/view";
import { tabNames } from "../SidecarTabStrip/tab-identity";
import { useCompanionMaterial } from "../../../../hooks/useCompanionMaterial";
import { useCardIdentities } from "../../../../hooks/useCardIdentities";
import { cardTypeFromName } from "@shared/card-name";
import { useWorkspace } from "../WorkspaceProvider/provider";
import { PaneScope } from "./PaneScope";
import { WorkspaceControls, RestoreCardsControl } from "./WorkspaceControls";
import type { BarToggle } from "./FullScreenBarControls";
import { isWorkspacePdf } from "./pdf-pane-view";
import { workspacePanelId, workspaceTabId } from "../address";
import { TranscriptFloatingControls } from "../TranscriptFloatingControls";
import { isMarkdownPath } from "../../../file-view-data";
import type { SidecarTab } from "../../sidecar-tabs";
import type { PaneId } from "../state-types.js";
import type { AddSelectionInput } from "../../../../lib/selection/position";
import { withoutFragment, type NavigateHint, type ViewTarget } from "../../../../lib/view-url";
import { SYSTEM_CARD_PATHS } from "@shared/system-card-paths";
import { CardFrame, useChildEscape, useFocusReturn, type ChildCard } from "../ChildCardFrame";
import { displayName } from "../../../../lib/display-name";
import type { SessionContentBlock } from "../../../../api";
import { useTurnEditedPaths } from "./turn-edits";
import { IntentionStrip } from "../../../intention/IntentionStrip";
import { useActivityLogger } from "../../../../lib/activity/scope";
import { useHeadingScrollLog } from "../../../../lib/activity/scroll-heading";
import { WorkspaceUpdating } from "../../WorkspaceUpdating";
import { printForegroundCard } from "../../../../lib/print-card";

interface CardCallbacks {
  onAddSelection?: (selection: AddSelectionInput) => void;
}

/** Its tab names the panel; focused, or on top of another card, it has no tab, so the card's title does. */
function panelName({ path, visible, untabbed, identities }: { path: string; visible: boolean; untabbed: boolean; identities: Map<string, { title?: string }> }) {
  if (untabbed) return { "aria-label": identities.get(path)?.title ?? displayName(path) };
  return { "aria-labelledby": visible ? workspaceTabId(path) : undefined };
}

/** Links in a system card (Browse, the dashboard) open as they always have, and a link to one never opens on top. */
const SYSTEM_PATHS: ReadonlySet<string> = new Set(Object.values(SYSTEM_CARD_PATHS));

/** The row above a card: its pane's tabs, drawn by the card in front for itself or for the card below it. */
function CardTabRow({ tab, tabs, pane, identities, focused, workspacePdf, bar }: { bar: BarToggle; tab: SidecarTab; tabs: SidecarTab[]; pane: PaneId;
  identities: ReturnType<typeof useCardIdentities>; focused: boolean; workspacePdf: boolean }) {
  const workspace = useWorkspace();
  const { boxSlug } = useParams({ strict: false });
  const names = tabNames(tabs.map(({ target: { path } }) => ({ path, title: identities.get(path)?.title ?? displayName(path) })));
  const closeLabel = useQuestionCloseLabel(tabs.map((item) => item.target.path));
  if (!workspace) return null;
  const { onSelectTab: handleSelectTab, onCloseTab: handleCloseTab, onTogglePin: handleTogglePin } = workspace;
  const controls = <WorkspaceControls pane={pane} bar={bar} tabNames={names} pdfPath={workspacePdf ? tab.target.path : undefined} />;
  // Focused, the card has the window: no tab row, only arrows to the pane's other tabs and a way back out.
  if (focused) return <div className="bbx-companion-focus-controls">{controls}</div>;
  return <div className="bbx-companion-tabs flex shrink-0 items-stretch min-w-0">
    <SidecarTabStrip id={workspace.mobile ? "bbx-panel-tabs-mobile" : pane === "left" ? "bbx-panel-tabs" : "bbx-panel-tabs-right"} tabs={tabs} activePath={tab.over ?? tab.target.path} shownPath={tab.target.path} identities={identities} boxSlug={boxSlug}
      onSelectTab={handleSelectTab} onCloseTab={handleCloseTab} onTogglePin={handleTogglePin} closeLabel={closeLabel} />
    {controls}
  </div>;
}

function WorkspaceCard({ tab, pane, visible, covered, editing, barShown, onBarShown, onAddSelection }: CardCallbacks & { tab: SidecarTab; pane: PaneId;
  /** The app bar shows over full-screen cards: one state for them all, so a step to another tab keeps it. */
  barShown: boolean; onBarShown: (shown: boolean) => void;
  /** The card in front in its pane. */
  visible: boolean;
  /** The card below the child in front: drawn, and out of reach. */
  covered: boolean; editing: boolean }) {
  // The card element sits above its own PaneScope, so it logs with its path directly.
  const logActivity = useActivityLogger();
  const logScrollHeading = useHeadingScrollLog(tab.target.path);
  const workspace = useWorkspace();
  const desk = useCompanionMaterial(tab.target.path);
  const tabs = workspace ? workspace.tabsForPane(pane) : [];
  const identities = useCardIdentities([...tabs.map((item) => item.target.path), ...(tab.over === undefined ? [] : [tab.target.path])]);
  const titleOf = (path: string) => identities.get(path)?.title ?? displayName(path);
  const child: ChildCard | null = tab.over === undefined ? null : { pane, belowName: titleOf(tab.over),
    onClose: () => workspace?.closeChild(tab.target.path),
    onPromote: () => workspace?.dispatch({ type: "promoteTab", path: tab.target.path, at: Date.now() }) };
  useChildEscape({ desk, active: visible, child });
  const rememberOpener = useFocusReturn({ desk, covered, visible });
  if (!workspace) return null;
  const workspacePdf = isWorkspacePdf(tab.target.path, tab.target.viewer);
  const themedSurface = cardTypeFromName(tab.target.path) !== undefined || isMarkdownPath(tab.target.path);
  const focused = !workspace.mobile && workspace.state.layout.kind === "focus";
  const handleNavigate = (target: ViewTarget, hint?: NavigateHint) => {
    logActivity({ card: tab.target.path, kind: "navigated", detail: target.path });
    rememberOpener();
    const over = !SYSTEM_PATHS.has(tab.target.path) && !SYSTEM_PATHS.has(target.path);
    workspace.open(target, { ...hint, originatingPane: pane, ...(over ? { from: tab.target.path } : {}) });
  };
  const fileView = <FileView path={tab.target.path} mode="companion" workspacePdf={workspacePdf} rendererName={tab.target.viewer} params={tab.target.params} viewState={tab.target.viewState} fragment={tab.target.fragment}
    canPushViewState={visible ? child === null : false}
    onViewStateChange={(viewState, method) => workspace.updateTarget({ ...tab.target, viewState }, method)}
    onSelectRenderer={(viewer) => workspace.updateTarget({ ...withoutFragment(tab.target), viewer, viewState: null })}
    onMoved={(path) => workspace.retargetCard(tab.target.path, path)}
    onNavigate={handleNavigate}
    onAddSelection={onAddSelection} />;
  const drawn = visible || covered;
  // Named by side, so the two panes' "Focus card" and "Properties" are told apart.
  return <div ref={desk} hidden={!drawn} {...(!visible ? { inert: "" } : {})} aria-hidden={covered || undefined} data-workspace-card={tab.target.path} data-active-card={themedSurface || undefined} data-card-focused={focused || undefined} data-bar-shown={barShown || undefined}
    data-child-card={child === null ? undefined : true} role="group" aria-label={pane === "left" ? "Left pane" : "Right pane"}
    style={{ gridColumn: workspace.mobile || workspace.state.layout.kind === "focus" ? "1 / -1" : pane === "left" ? "1" : "2", gridRow: "2 / span 2" }}
    className={drawn ? "bbx-companion-desk bbx-workspace-desk relative min-w-0 min-h-0" : "hidden"}>
    {visible ? <CardTabRow tab={tab} tabs={tabs} pane={pane} identities={identities} focused={focused} workspacePdf={workspacePdf} bar={{ shown: barShown, onToggle: () => onBarShown(!barShown) }} /> : null}
    <CardFrame child={child} visible={visible}>
        <div role="tabpanel" id={workspacePanelId(tab.target.path)} {...panelName({ path: tab.target.path, visible, untabbed: focused || child !== null, identities })} tabIndex={0} aria-hidden={!drawn} aria-busy={editing || undefined} data-bbx-scan="exclude"
          data-card-content={themedSurface ? "card" : "neutral"}
          className="bbx-interface-card-desk flex-1 min-h-0 overflow-auto"
          onFocus={() => workspace.activate(tab.target.path)}
          onScroll={(event) => {
            if (!visible) return;
            logScrollHeading(event.currentTarget);
          }}>
          <PaneScope pane={pane} card={tab.target.path} visible={visible} material={!themedSurface}>{fileView}</PaneScope>
        </div>
    </CardFrame>
    {/* Always mounted so a screen reader hears the text appear. Out of flow:
        the tab strip measures its row, and a child there would resize it. */}
    {visible ? <WorkspaceUpdating editing={editing} /> : null}
  </div>;
}
/**
 * Card roots and the singleton transcript never change React parents on move.
 *
 * `children` (the transcript) is new on every streamed token. The callbacks
 * are destructured by name, never gathered with a rest spread: a rest object
 * is new on every render, so the compiler would rebuild every card element
 * and re-render each open card per token (`components/chat/AGENTS.md`,
 * "Workspace card roots survive presentation changes").
 */
export function WorkspaceCanvas({ children, strip, turnActive, turnTools, onAddSelection }: CardCallbacks & {
  children: ReactNode;
  /**
   * The conversation strip (`ConversationStrip`): its own full-width row
   * above the grid, so it tops the cards and the messages in every layout.
   */
  strip: ReactNode;
  /** A chat turn is running; with `turnTools`, marks the documents it is editing. */
  turnActive: boolean;
  turnTools: readonly SessionContentBlock[];
}) {
  const workspace = useWorkspace();
  const edited = useTurnEditedPaths({ turnActive, turnTools, openPaths: Object.values(workspace?.state.tabs ?? {}).map((tab) => tab.target.path) });
  const visiblePaths = Object.values(workspace?.projection.visiblePaths ?? {});
  const [barShown, setBarShown] = useState(false);
  const [visited, setVisited] = useState<Set<string>>(() => new Set(visiblePaths));
  useEffect(() => {
    setVisited((old) => visiblePaths.every((path) => old.has(path)) ? old : new Set([...old, ...visiblePaths]));
  }, [visiblePaths]);
  const foregroundPath = workspace?.projection.foregroundPath ?? null;
  // Cmd-P prints the card in front, as its Print control would; with no card
  // in front, the conversation prints.
  useEffect(() => {
    if (foregroundPath === null) return;
    const mark = () => printForegroundCard(document.getElementById(workspacePanelId(foregroundPath)));
    window.addEventListener("beforeprint", mark);
    return () => window.removeEventListener("beforeprint", mark);
  }, [foregroundPath]);
  if (!workspace) return <>{strip}{children}</>;
  const { projection, mobile } = workspace;
  const transcript = projection.transcript;
  const split = !mobile && workspace.state.layout.kind === "split" && transcript !== "full";
  return <><VisuallyHidden as="h1">Workspace</VisuallyHidden>{strip}<div className="grid flex-1 min-h-0 min-w-0" style={{ gridTemplateColumns: split ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)", gridTemplateRows: "auto auto minmax(0, 1fr)" }}>
    {/* Row 1 holds only the intention strip, above the cards (or above the chat when no card is open).
        Row 2 is the tab rows', shared so a child and the card below it line up. */}
    <IntentionStrip split={split} />
    {Object.values(workspace.state.tabs).map((tab) => {
      const path = tab.target.path;
      const covered = workspace.displayReady === true && visiblePaths.some((shown) => workspace.state.tabs[shown]?.over === path);
      if (!visited.has(path) && !visiblePaths.includes(path) && !covered) return null;
      const pane = workspace.state.panes.left.paths.includes(path) ? "left" : "right";
      return <WorkspaceCard key={path} tab={tab} pane={pane} visible={workspace.displayReady === true && visiblePaths.includes(path)} covered={covered} editing={edited.has(path)} barShown={barShown} onBarShown={setBarShown} onAddSelection={onAddSelection} />;
    })}
    <div hidden={!workspace.transcriptVisible} {...(!workspace.transcriptVisible ? { inert: "" } : {})} className={workspace.transcriptVisible ? "bbx-conversation-desk flex flex-col min-h-0 min-w-0 relative" : "hidden"}
      style={{ gridRow: split && (transcript === "left" || transcript === "right") ? "1 / -1" : "2 / span 2", gridColumn: transcript === "right" ? "2" : transcript === "left" ? "1" : "1 / -1" }}>
      <TranscriptFloatingControls restore={projection.restorePane ? <RestoreCardsControl /> : null}>{children}</TranscriptFloatingControls>
    </div>
  </div></>;
}
