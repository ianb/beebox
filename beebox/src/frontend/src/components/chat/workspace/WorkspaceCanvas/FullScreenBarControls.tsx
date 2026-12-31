/**
 * What a full-screen card's controls hold of the app bar, which is hidden there:
 * the select button, and a button that shows the bar itself. The second one has
 * a dot while the bar holds a question or an error that waits.
 */

import { FullScreenSelectButton } from "../../../PointSelection";
import { hasDebugLogBeenOpened, useErrorCount } from "../../../DebugLog";
import { trpc } from "../../../../lib/trpc/client";
import { Button } from "../../../ui/Button";
import { ControlIcon } from "../PaneControls";
import type { PaneId } from "../state-types.js";

/** Whether the app bar shows over the full-screen card, and the way to change it. */
export interface BarToggle { shown: boolean; onToggle: () => void }

export function FullScreenBarControls({ pane, bar, selects }: { pane: PaneId; bar: BarToggle;
  /** Whether a passage of this card can be marked: not in the browser's PDF viewer. */
  selects: boolean }) {
  const errors = useErrorCount();
  // The bar's own query: it stays mounted, so this asks for nothing more.
  const questions = trpc.status.navStatus.useQuery().data?.counts.pendingQuestions ?? 0;
  const waiting = !bar.shown && (questions > 0 || (hasDebugLogBeenOpened() && errors > 0));
  const { onToggle: handleToggle } = bar;
  return <>
    {bar.shown || !selects ? null : <FullScreenSelectButton id={`bbx-pane-${pane}-select`} />}
    <span className="relative inline-flex">
      <Button id={`bbx-pane-${pane}-bar`} intent="ghost" size="sm" aria-expanded={bar.shown} label={bar.shown ? "Hide top bar" : waiting ? "Show top bar (something is waiting)" : "Show top bar"}
        icon={<ControlIcon path={bar.shown ? "M3 4h18v16H3zM3 9h18M9 16l3-3 3 3" : "M3 4h18v16H3zM3 9h18M9 13l3 3 3-3"} />} onClick={handleToggle} />
      {waiting ? <span aria-hidden="true" className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-danger pointer-events-none" /> : null}
    </span>
  </>;
}
