import { SYSTEM_CARD_PATHS } from "@shared/system-card-paths";
/**
 * The `PlacePill`'s landmark menu — the app bar's activity switcher
 * (plan:top-nav-ia Track C1, reshaped by plan:box-screen
 * track 3). Split out of PlacePill.tsx to keep both files under the line cap,
 * mirroring `VoiceChip-panels.tsx`.
 *
 * Layout follows the boxholder's stable-above-variable rule: the fixed rows
 * ("Box: <name>", which opens the box screen, and "Find a landmark") come
 * first, then a divider and a "Switch to" header, then the landmark list,
 * which varies per box. The unassigned bucket is deliberately NOT rendered
 * here — the menu lists landmarks only; landmark-less chats live on the
 * Landmarks page.
 */


import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MenuItem, MenuDivider } from "../ui/menu-item";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { href } from "../../lib/routing";
import { withBase } from "../../api";
import { trpc } from "../../lib/trpc/client";
import { SelectField } from "../ui/fields/field";
import { LandmarkList, type SwitchLandmark } from "./PlacePill-landmarks";
import { isLargeLandmarkList, LANDMARK_ORDER_LABELS, LANDMARK_ORDERS, type LandmarkOrder } from "./landmark-order";
import { readLandmarkOrder, writeLandmarkOrder } from "./landmark-order-pref";

export type { SwitchLandmark } from "./PlacePill-landmarks";

function SectionHeader({ children }: { children: ReactNode }) {
  return (
    <div className="px-3 pt-2 pb-1 text-xs uppercase tracking-wide text-warm-700">{children}</div>
  );
}


/**
 * Parse failures, surfaced rather than swallowed: a hand-edited landmark card
 * that no longer parses would otherwise just vanish from the only activity
 * switcher. The Landmarks page shows which cards (Track D).
 */
function ProblemRow({ count, boxSlug }: { count: number; boxSlug: string }) {
  if (count === 0) return null;
  return (
    <>
      <MenuDivider />
      <MenuItem id="bbx-switch-menu-problems" to={href(`/${boxSlug}/views/${SYSTEM_CARD_PATHS.landmarks}`)} danger>
        ⚠ {count} landmark card{count === 1 ? "" : "s"} didn&rsquo;t parse
      </MenuItem>
    </>
  );
}

interface SwitchMenuProps {
  boxSlug: string;
  boxName: string;
  /** The place's dir, for highlighting the landmark the user is already in. */
  currentDir: string | null;
  /** null while the lazy `chat.placeMenu` query is still resolving. */
  landmarks: SwitchLandmark[] | null;
  /** True when that query failed — the list is null for a reason worth saying. */
  landmarksFailed: boolean;
  /** Retry the failed landmark load, from the error row. */
  onRetryLandmarks: () => void;
  problemCount: number;
  onSelectLandmark: (dir: string) => void;
}

const ORDER_OPTIONS = LANDMARK_ORDERS.map((order) => ({ value: order, label: LANDMARK_ORDER_LABELS[order] }));

function isOrder(value: string): value is LandmarkOrder {
  return ORDER_OPTIONS.some((option) => option.value === value);
}

/**
 * The chosen landmark order and, for "Recent files", the activity it sorts
 * by. This body mounts only while the menu is open, so the activity query
 * runs on open, never at rest, and refetches over its cached value on each
 * later open (`plan:landmark-menu-sort`).
 */
function useLandmarkOrder(boxSlug: string, landmarks: SwitchLandmark[] | null) {
  const [chosen, setChosen] = useState<LandmarkOrder>(() => readLandmarkOrder(boxSlug));
  const large = isLargeLandmarkList(landmarks);
  // A small list has no order control, so a stored choice does not apply.
  const order: LandmarkOrder = large ? chosen : "chat";
  // A stable key: the same set of dirs, whatever order the rows arrived in.
  const dirs = useMemo(
    () => (landmarks === null ? [] : [...new Set(landmarks.map((lm) => lm.dir))].toSorted()),
    [landmarks],
  );
  const activity = trpc.landmarks.fileActivity.useQuery({ dirs }, { enabled: order === "files" && dirs.length > 0 });
  const activityError = activity.error;
  useEffect(() => {
    if (activityError !== null) console.error("[app-bar] switch menu: landmarks.fileActivity failed:", activityError.message);
  }, [activityError]);
  const choose = (next: LandmarkOrder) => {
    setChosen(next);
    writeLandmarkOrder(boxSlug, next);
  };
  const status = order !== "files" ? null
    : activityError !== null ? { text: "Couldn\u2019t read file activity", busy: false }
      : activity.data === undefined ? { text: "Sorting by recent files\u2026", busy: true }
        : null;
  // A failed refresh falls back to chat order rather than a stale file order.
  const latest = activityError === null ? activity.data?.latest : undefined;
  return { large, order, chosen, choose, latest, status };
}

/**
 * The box row is a plain document navigation to the box screen, not a router
 * link: in a browser it loads the web box screen, and the native shell
 * intercepts it to show its own (plan:box-screen, track 4).
 */
export function SwitchMenuBody(props: SwitchMenuProps): ReactNode {
  const {
    boxSlug, boxName, currentDir, landmarks, landmarksFailed,
    onRetryLandmarks, problemCount, onSelectLandmark,
  } = props;
  const [searchOpen, setSearchOpen] = useState(false);
  const order = useLandmarkOrder(boxSlug, landmarks);
  // The dialog's native keydown listener depends on this callback's identity.
  const cancelSearch = useCallback(() => setSearchOpen(false), []);
  const previousSearchOpen = useRef(searchOpen);
  useEffect(() => {
    if (previousSearchOpen.current && !searchOpen) {
      document.getElementById("bbx-switch-menu-landmark-search-toggle")?.focus();
    }
    previousSearchOpen.current = searchOpen;
  }, [searchOpen]);
  return (
    <>
      <MenuItem id="bbx-switch-menu-box" href={withBase(`/${boxSlug}/box`)}>
        <span className="block min-w-0 truncate">Box: {boxName}</span>
      </MenuItem>
      <MenuItem id="bbx-switch-menu-landmarks" to={href(`/${boxSlug}/views/${SYSTEM_CARD_PATHS.landmarks}`)}>
        <span className="block">Find a landmark</span>
        {/* The glossary's gloss, where a newcomer first meets the word (plan:front-door, Track E). */}
        <Text as="span" size="xs" tone="muted" className="block">the places you jump to most</Text>
      </MenuItem>
      <MenuDivider />
      <div className="flex items-center justify-between gap-1 pr-2"><SectionHeader>Switch to</SectionHeader>
        {order.large ? (
          <SelectField
            id="bbx-switch-menu-landmark-order"
            label="Sort landmarks"
            hideLabel
            className="ml-auto"
            inputClassName="w-auto px-2 py-0.5 text-xs"
            value={order.chosen}
            options={ORDER_OPTIONS}
            onChange={(value) => { if (isOrder(value)) order.choose(value); }}
          />
        ) : null}
        {order.large ? (
          <Button
            id="bbx-switch-menu-landmark-search-toggle"
            intent="ghost"
            size="sm"
            label="Search landmarks"
            icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>}
            aria-expanded={searchOpen}
            aria-controls="bbx-switch-menu-landmark-search"
            onClick={() => setSearchOpen(true)}
          />
        ) : null}
      </div>
      <LandmarkList
        landmarks={landmarks}
        failed={landmarksFailed}
        onRetry={onRetryLandmarks}
        boxSlug={boxSlug}
        currentDir={currentDir}
        onSelectLandmark={onSelectLandmark}
        searchOpen={searchOpen}
        onCancelSearch={cancelSearch}
        order={order.order}
        latest={order.latest}
        orderStatus={order.status}
      />
      <ProblemRow count={problemCount} boxSlug={boxSlug} />
    </>
  );
}
