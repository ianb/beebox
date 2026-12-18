import { workspaceRouteTarget } from "../../lib/system-card-navigation";
import { SYSTEM_CARD_PATHS } from "@shared/system-card-paths";
/**
 * The unified app bar (plan:top-nav-ia Track C) — one gradient row,
 * every page, every width.
 *
 * There is no link row, box `<select>`, or hamburger any more: navigation
 * lives in the `PlacePill`'s two menus (landmark / folder), the box-wide
 * pages in the profile menu, and the box's own `nav.card` entries on the box
 * screen. What's left beside the pill is attention and meta —
 * the attention badges (`app-nav-badges.tsx`) and the profile menu — plus the
 * chip slot chat pages portal their session/voice chips into (Track C2).
 *
 * The bar is deliberately ONE responsive element rather than a mobile/desktop
 * pair. Nothing here diverges by width once the link row is gone: the pill
 * handles its own truncation (`sm:` on the box prefix and the dir label), the
 * chips drop their wordmarks at `sm:`, and the badges/avatar are
 * width-agnostic. That is also what lets the chip slot be a single portal
 * target instead of a set (`app-bar-chrome.tsx`).
 *
 * The right-hand group is `shrink-0` on purpose — its members are icons and
 * counts with nothing left to give — which makes the pill's label the one
 * thing that yields. That is only safe while the group FITS: at 375px with a
 * chat open it once measured 349px of a 351px row and the label reached zero.
 * Anything added here is taken from the label that says where you are, so
 * size it against the phone before adding it.
 *
 * Lives in components/ so the gradient, hover states, and menu styling stay
 * alongside the navigation logic. The app-shell just imports <AppNav>.
 */

import { useParams, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useCurrentUser, type CurrentUser } from "../../hooks/useCurrentUser";
import { useBoxName } from "../../hooks/useBoxName";
import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { oneOf } from "../../lib/live-refresh";
import { trpc } from "../../lib/trpc/client";
import { Menu } from "../ui/Menu";
import { MenuItem, MenuDivider } from "../ui/menu-item";
import { AppNavFace } from "../app-bar-faces/AppNavFace";
import { ProfileButtonFace } from "../app-bar-faces/ProfileButtonFace";
import { PresenceHeads } from "./PresenceHeads";
import { href } from "../../lib/routing";
import { withBase } from "../../api";
import { PlacePill } from "./PlacePill";
import { BoxPageMenuItems } from "./BoxPageMenuItems";
import { AttentionBadges } from "./app-nav-badges";
import { AppBarChipSlot, useAppBarPublishedPlace } from "../app-bar-chrome";
import { placeLabel } from "../../lib/place-label";
import { usePointSelection } from "../point-selection-context";
import { captureSelectedText } from "../SelectionCapture";
import { COMPOSER_FOCUS_KEYS } from "../chat/shortcuts";

function PointSelectionButton({ standalone }: { standalone: boolean }) {
  const mode = usePointSelection();
  const capturedOnPress = useRef(false);
  useEffect(() => { if (standalone) mode?.setActive(false); }, [standalone, mode]);
  if (standalone || !mode) return null;
  return <button id="bbx-point-select" type="button" aria-label={mode.active ? "Done selecting" : "Select content"}
    title={mode.active ? "Done selecting" : "Select content (Ctrl+L adds selected text)"} aria-pressed={mode.active}
    aria-keyshortcuts={mode.active ? undefined : COMPOSER_FOCUS_KEYS}
    onPointerDown={(event) => {
      if (event.pointerType === "mouse" && !mode.active && captureSelectedText()) {
        event.preventDefault();
        capturedOnPress.current = true;
      }
    }}
    onClick={(event) => {
      if (capturedOnPress.current) { capturedOnPress.current = false; return; }
      if (event.detail === 0 && !mode.active && captureSelectedText()) return;
      mode.setActive(!mode.active);
    }}
    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${mode.active ? "bg-white/30" : "hover:bg-white/20"}`}>
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 3 12 9-5.7.8-2.6 5.1L5 3Z" />
      <circle cx="18" cy="18" r="3.5" />
      <path d="M18 16.8v2.4m-1.2-1.2h2.4" />
    </svg>
  </button>;
}

/**
 * Profile avatar + dropdown menu — the bar's "meta" corner: Settings,
 * Admin and the box browser, the box-wide pages (Dashboard, Browse, History, Storage summary),
 * then the device items.
 */
export function ProfileMenu({ user, boxSlug, onToggleDebugLog, onToggleSourceView }: { user: CurrentUser | null; boxSlug: string; onToggleDebugLog: () => void; onToggleSourceView: () => void }) {
  const location = useRouterState({ select: (s) => s.location });
  const base = `/${boxSlug}`;
  const activePath = workspaceRouteTarget({ pathname: location.pathname, searchStr: location.searchStr, search: location.search })?.path;
  const isOnSettings = activePath === SYSTEM_CARD_PATHS.settings;
  const isOnAdmin = activePath === SYSTEM_CARD_PATHS.admin;

  return (
    <Menu
      align="right"
      trigger={({ toggle, ariaProps }) => <ProfileButtonFace user={user} onClick={toggle} ariaProps={ariaProps} />}
    >
      {user ? (
        <div className="px-3 py-2 border-b border-warm-100">
          <div className="font-medium text-warm-900 truncate">{user.name}</div>
          <div className="bbx-profile-email text-xs text-warm-700 truncate">{user.email}</div>
        </div>
      ) : null}
      <MenuItem id="bbx-profile-menu-settings" to={href(`${base}/views/${SYSTEM_CARD_PATHS.settings}`)} active={isOnSettings}>Settings</MenuItem>
      <MenuItem id="bbx-profile-menu-admin" to={href(`${base}/views/${SYSTEM_CARD_PATHS.admin}`)} active={isOnAdmin}>Admin</MenuItem>
      {/* The box browser the agent also drives, in its own tab (plan:shared-browser, Track E). */}
      <MenuItem id="bbx-profile-menu-browser" href={withBase(`/${boxSlug}/browser/`)} target="_blank">Web browser</MenuItem>
      <MenuDivider />
      <BoxPageMenuItems boxSlug={boxSlug} />
      <MenuDivider />
      <MenuItem id="bbx-profile-menu-source-view" onClick={onToggleSourceView}>Source View</MenuItem>
      <MenuItem id="bbx-profile-menu-debug-log" onClick={onToggleDebugLog}>Debug Log</MenuItem>
      <MenuItem id="bbx-profile-menu-reload" onClick={() => window.location.reload()}>Reload</MenuItem>
      {user ? <MenuItem id="bbx-profile-menu-sign-out" href={withBase("/auth/logout")}>Sign out</MenuItem> : null}
    </Menu>
  );
}

export function AppNav({ onToggleDebugLog, onToggleSourceView, standalone: standaloneProp }: { onToggleDebugLog: () => void; onToggleSourceView: () => void; standalone?: boolean }) {
  const standalone = standaloneProp ?? false;
  const { boxSlug } = useParams({ strict: false });
  const location = useRouterState({ select: (s) => s.location });
  const currentUser = useCurrentUser();

  const base = `/${boxSlug}`;

  // Open on-plate todo count (escalated + on-plate) — the plan's one
  // app-level todo affordance (plan:todo-annotation
  // Track 4), and the only query the bar makes at rest.
  // `status.navStatus`, not `status.status`: the bar renders this one count
  // and nothing else, and it mounts on EVERY page — the fuller dashboard
  // payload (git status/log + a full box card walk) cost ~275 ms per page for
  // fields nothing here reads. Everything the menus need is fetched on their
  // first open (`PlacePill`), never at rest.
  const utils = trpc.useUtils();
  const statusQuery = trpc.status.navStatus.useQuery();
  const onPlateTodos = statusQuery.data ? statusQuery.data.counts.onPlateTodos : 0;
  const escalatedTodos = statusQuery.data ? statusQuery.data.counts.escalatedTodos : 0;
  const pendingQuestions = statusQuery.data ? statusQuery.data.counts.pendingQuestions : 0;

  // A burst of card-created/file-change events (e.g. a bulk upload) would
  // otherwise fire one invalidate per event; coalesce to one per burst, and
  // skip it entirely while the tab is hidden — nothing on screen needs the
  // count refreshed until the bar is looked at again.
  //
  // Todos live in cards and files; a question card's arrival is a
  // card-created. The question lifecycle events are what the count cannot see
  // from a file write alone — an answered/dismissed/expired question leaves
  // the pending set without a new card appearing.
  useLiveRefresh({
    when: oneOf("card-created", "file-change", "question-answered", "question-dismissed", "question-expired"),
    refresh: () => { void utils.status.navStatus.invalidate(); },
    burstMs: 500,
  });

  const { boxName } = useBoxName();
  // A page that knows its own place publishes it (chat: the session's context
  // dir — Track C2); every other route falls back to the route-derived map.
  const publishedPlace = useAppBarPublishedPlace();
  const place = publishedPlace ?? placeLabel({ pathname: location.pathname, boxSlug: boxSlug ?? "" });

  return (
    <AppNavFace pill={<PlacePill boxSlug={boxSlug ?? ""} boxName={boxName} place={place} />}>
      {/* Chat's session + voice chips portal in here (Track C2). */}
      <AppBarChipSlot />
      <PointSelectionButton standalone={standalone} />
      <AttentionBadges base={base} pendingQuestions={pendingQuestions} onPlateTodos={onPlateTodos} escalatedTodos={escalatedTodos} onToggleDebugLog={onToggleDebugLog} />
      {/* The heads of others in this chat hang below the avatar (docs/chat-presence.md). */}
      <div className="relative flex">
        <ProfileMenu user={currentUser} boxSlug={boxSlug || ""} onToggleDebugLog={onToggleDebugLog} onToggleSourceView={onToggleSourceView} />
        <PresenceHeads />
      </div>
    </AppNavFace>
  );
}
