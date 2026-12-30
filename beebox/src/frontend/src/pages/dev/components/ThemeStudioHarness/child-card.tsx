import { CardFrame, type ChildCard } from "../../../../components/chat/workspace/ChildCardFrame";

/** The specimen has nothing to close. */
const stay = () => null;
const CHILD: ChildCard = { pane: "left", belowName: "Orchard notes", onClose: stay, onPromote: stay };

/**
 * A card opened on top of another, as a workspace pane draws it: the shade and
 * the bar, which takes its colors from the theme. The card inside is left
 * empty, since the card specimens already cover card text.
 */
export function StudioChildCard() {
  return <div className="bbx-companion-desk bbx-workspace-desk relative min-w-0 h-64" data-workspace-card="studio-child" data-active-card data-child-card>
    <div className="bbx-companion-tabs" />
    <CardFrame child={CHILD} visible>
      <div className="bbx-interface-card-desk flex-1 min-h-0" data-card-content="card" />
    </CardFrame>
  </div>;
}
