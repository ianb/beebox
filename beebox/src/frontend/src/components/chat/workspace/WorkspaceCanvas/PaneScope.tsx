import type { ReactNode } from "react";
import { WorkspacePaneContext } from "../use-open-beside/hook";
import { PaneCardProvider } from "../../../../lib/activity/scope";
import { CardTabsContext } from "../../../../lib/card-link-click";
import { MaterialContext } from "../../../ui/material";
import { CardVisibilityProvider } from "../../everywhere/card-context/context";
import type { PaneId } from "../state-types.js";

/**
 * What a card's content learns about where it sits: whether it is in front, its
 * pane, that links can open tabs here, and its own path for activity. A neutral
 * desk is a `material` the system theme may ink; a card sets its own.
 */
export function PaneScope({ pane, card, visible, material, children }: { pane: PaneId; card: string; visible: boolean; material: boolean; children: ReactNode }) {
  const content = <CardTabsContext.Provider value><PaneCardProvider card={card}>{children}</PaneCardProvider></CardTabsContext.Provider>;
  return <MaterialContext.Provider value={material}><CardVisibilityProvider visible={visible}>
    <WorkspacePaneContext.Provider value={pane}>{content}</WorkspacePaneContext.Provider>
  </CardVisibilityProvider></MaterialContext.Provider>;
}
