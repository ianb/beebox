import { Button } from "../../../ui/Button";
import { useWorkspace } from "../WorkspaceProvider/provider";
import type { PaneId } from "../state-types.js";
import { PdfPaneMenu } from "./PdfPaneMenu";
import { adjacentTabPath } from "../state-model.js";
import { FullScreenBarControls, type BarToggle } from "./FullScreenBarControls";
import { ControlIcon, PaneControls } from "../PaneControls";

export function WorkspaceControls({ pane, pdfPath, tabNames, bar }: { pane: PaneId; bar: BarToggle; pdfPath?: string; tabNames: ReadonlyMap<string, string> }) {
  const workspace = useWorkspace();
  if (!workspace) return null;
  const { state, mobile, dispatch } = workspace;
  const viewport = mobile ? "mobile" : "desktop";
  const previous = adjacentTabPath(state, { pane, step: "previous" });
  const next = adjacentTabPath(state, { pane, step: "next" });
  return <PaneControls pane={pane} mobile={mobile} focused={state.layout.kind === "focus"}
    adjacent={previous === null || next === null ? null : { previous: tabNames.get(previous) ?? previous, next: tabNames.get(next) ?? next }}
    onStep={(step) => dispatch({ type: "stepTab", pane, step, at: Date.now() })}
    pdfMenu={pdfPath ? <PdfPaneMenu key={pdfPath} path={pdfPath} pane={pane} /> : null}
    barControls={state.layout.kind === "focus" ? <FullScreenBarControls pane={pane} bar={bar} selects={pdfPath === undefined} /> : null}
    onAction={(action) => dispatch(action === "showChat" ? { type: action, pane, viewport } : { type: action, pane })} />;
}

export function RestoreCardsControl() {
  const workspace = useWorkspace();
  if (!workspace?.projection.restorePane) return null;
  const pane = workspace.projection.restorePane;
  return <Button id="bbx-workspace-show-cards" intent="secondary" shape="circle" size="sm" label={`Restore cards (${workspace.tabsForPane(pane).length})`} icon={<ControlIcon path="M7 3h13v15H7zM4 7H2v15h13v-2" />} onClick={() => workspace.restoreCards(pane)} />;
}
