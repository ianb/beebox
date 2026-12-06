/**
 * The place menu's sort control (`plan:landmark-menu-sort`): a borderless
 * sort icon in the "Switch to" header that opens a row of four choices, each
 * an icon with a short word under it. Chosen by the boxholder over a select.
 */

import type { ReactNode } from "react";
import { Button } from "../ui/Button";
import { LANDMARK_ORDER_LABELS, LANDMARK_ORDERS, type LandmarkOrder } from "./landmark-order";

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
  );
}

const SORT_ICON = <Svg><path d="M4 6h16M4 12h10M4 18h4" /></Svg>;

function TextIcon({ children }: { children: string }) {
  return <span aria-hidden className="text-xs font-semibold leading-4 tracking-tight">{children}</span>;
}

const ORDER_ICONS: Record<LandmarkOrder, ReactNode> = {
  chat: <Svg><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.4A8 8 0 1 1 21 12z" /></Svg>,
  files: <Svg><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>,
  name: <TextIcon>A–Z</TextIcon>,
  folder: <TextIcon>/a–z</TextIcon>,
};

/** The word under each icon; the full name is the button's accessible name. */
const ORDER_WORDS: Record<LandmarkOrder, string> = {
  chat: "Chat",
  files: "Files",
  name: "Name",
  folder: "Folder",
};

export function SortToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button
      id="bbx-switch-menu-landmark-order"
      intent="ghost"
      size="sm"
      label="Sort landmarks"
      icon={SORT_ICON}
      aria-expanded={open}
      aria-controls="bbx-switch-menu-landmark-order-choices"
      onClick={onToggle}
    />
  );
}

export function OrderChoices({ order, onChoose }: { order: LandmarkOrder; onChoose: (order: LandmarkOrder) => void }) {
  return (
    <div id="bbx-switch-menu-landmark-order-choices" role="group" aria-label="Sort landmarks" className="flex gap-1 px-3 pb-2">
      {LANDMARK_ORDERS.map((option) => {
        const chosen = option === order;
        return (
          <button
            key={option}
            id={`bbx-switch-menu-landmark-order-${option}`}
            type="button"
            aria-pressed={chosen}
            aria-label={LANDMARK_ORDER_LABELS[option]}
            title={LANDMARK_ORDER_LABELS[option]}
            onClick={() => onChoose(option)}
            className={`flex flex-1 flex-col items-center gap-0.5 rounded py-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              chosen ? "bg-warm-100 text-warm-900" : "text-warm-600 hover:bg-warm-50"}`}
          >
            <span className="flex h-4 items-center">{ORDER_ICONS[option]}</span>
            <span aria-hidden className="text-[0.6875rem] leading-3">{ORDER_WORDS[option]}</span>
          </button>
        );
      })}
    </div>
  );
}
