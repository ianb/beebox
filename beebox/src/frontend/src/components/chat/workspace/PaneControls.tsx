import type { ReactNode } from "react";
import { Button } from "../../ui/Button";
import type { PaneId, TabStep } from "./state-types.js";

export function ControlIcon({ path }: { path: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

/** The names of the tabs either side of the active one; null when the pane has a single tab. */
export type AdjacentTabNames = Record<TabStep, string> | null;

function StepButton({ pane, step, name, onClick }: { pane: PaneId; step: TabStep; name: string; onClick: () => void }) {
  return <Button id={`bbx-pane-${pane}-${step}-tab`} intent="ghost" size="sm" label={`${step === "next" ? "Next" : "Previous"} tab: ${name}`}
    icon={<ControlIcon path={step === "next" ? "M9 5l7 7-7 7" : "M15 5l-7 7 7 7"} />} onClick={onClick} />;
}

/** The pane's buttons as drawn; the theme studio renders them with no workspace. */
export function PaneControls({ pane, mobile, focused, adjacent, pdfMenu, barControls, onAction, onStep }: {
  pane: PaneId;
  mobile: boolean;
  focused: boolean;
  adjacent: AdjacentTabNames;
  pdfMenu: ReactNode;
  /** Focused only: what stands in for the hidden app bar. */
  barControls?: ReactNode;
  onAction: (action: "backToSplit" | "moveActive" | "focusPane" | "showChat") => void;
  onStep: (step: TabStep) => void;
}) {
  return <div className="flex shrink-0 items-center gap-1 px-2" role="group" aria-label="Pane controls">
    {pdfMenu}
    {!mobile && focused ? <>
      {barControls}
      {adjacent ? <>
        <StepButton pane={pane} step="previous" name={adjacent.previous} onClick={() => onStep("previous")} />
        <StepButton pane={pane} step="next" name={adjacent.next} onClick={() => onStep("next")} />
      </> : null}
      <Button id={`bbx-pane-${pane}-unfocus`} intent="ghost" size="sm" label="Back to split" icon={<ControlIcon path="M3 4h18v16H3zM12 4v16" />} onClick={() => onAction("backToSplit")} />
    </> : <>
        {!mobile ? <>
          <Button id={`bbx-pane-${pane}-move`} intent="ghost" size="sm" label={`Move ${pane === "left" ? "right" : "left"}`} icon={<ControlIcon path={pane === "left" ? "M4 12h16m-6-6 6 6-6 6" : "M20 12H4m6-6-6 6 6 6"} />} onClick={() => onAction("moveActive")} />
          <Button id={`bbx-pane-${pane}-focus`} intent="ghost" size="sm" label="Focus card" icon={<ControlIcon path="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />} onClick={() => onAction("focusPane")} />
        </> : null}
        <Button id={`bbx-pane-${pane}-chat`} intent="ghost" size="sm" label="Minimize cards" icon={<ControlIcon path="M5 12h14" />} onClick={() => onAction("showChat")} />
      </>}
  </div>;
}
