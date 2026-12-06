import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { CardSymbolData } from "@shared/card-symbol";
import { MenuItem } from "../ui/menu-item";
import { ModalDialog } from "../ui/ModalDialog";
import { TextField } from "../ui/fields/field";
import { Button } from "../ui/Button";
import { CardMark } from "../ui/CardMark";
import { useIsomorphicLayoutEffect } from "../../hooks/use-isomorphic-layout-effect";
import { isComposing } from "../../lib/ime";
import { StatusMessage } from "../ui/StatusMessage";
import { isLargeLandmarkList, orderLandmarks, type LandmarkOrder, type OrderedEntry } from "./landmark-order";

/** One landmark row's data — the subset of `chat.byLandmark` this menu reads. */
export interface SwitchLandmark {
  /** Box-relative path of the landmark card — the row's identity (see below). */
  path: string;
  /** Box-relative dir; `""` for the root landmark. */
  dir: string;
  label: string;
  symbol: CardSymbolData | null;
  /** Sessions touched inside the fresh window — rendered as a badge when > 0. */
  freshCount: number;
}

function FreshCount({ count }: { count: number }) {
  if (count === 0) return null;
  return <span className="ml-auto shrink-0 text-xs text-warm-700 tabular-nums">{count}</span>;
}

/** Indent steps shown; deeper rows stay at this step so labels keep their room. */
const MAX_INDENT = 4;

function indentStyle(depth: number): { paddingLeft: string } | undefined {
  return depth === 0 ? undefined : { paddingLeft: `${Math.min(depth, MAX_INDENT) * 0.875}rem` };
}

function FolderHeader({ label, depth }: { label: string; depth: number }) {
  return (
    <div className="px-3 pt-2 pb-0.5 text-xs text-warm-600 truncate" style={indentStyle(depth)}>
      <span aria-hidden>📁 </span>{label}/
    </div>
  );
}

function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>, {
  query,
  setQuery,
  visibleLandmarks,
  onSelectLandmark,
  mobileViewport,
  onCancelSearch,
}: {
  query: string;
  setQuery: (value: string) => void;
  visibleLandmarks: SwitchLandmark[];
  onSelectLandmark: (dir: string) => void;
  mobileViewport: boolean;
  onCancelSearch: () => void;
}) {
  if (isComposing(event.nativeEvent)) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    const first = document.getElementById("bbx-switch-menu-landmark-first");
    if (first) first.focus();
    else if (visibleLandmarks[0] !== undefined) onSelectLandmark(visibleLandmarks[0].dir);
  }
  if (event.key === "Enter" && visibleLandmarks.length > 0) {
    event.preventDefault();
    const first = document.getElementById("bbx-switch-menu-landmark-first");
    if (first) first.click();
    else if (visibleLandmarks[0] !== undefined) onSelectLandmark(visibleLandmarks[0].dir);
  }
  if (event.key === "Escape") {
    if (query !== "") {
      event.stopPropagation();
      event.preventDefault();
      setQuery("");
    } else if (mobileViewport) {
      event.stopPropagation();
      event.preventDefault();
      onCancelSearch();
    }
  }
}

function useSearchViewport(searchOpen: boolean) {
  const [mobileViewport, setMobileViewport] = useState(false);
  const [visibleViewport, setVisibleViewport] = useState({ top: 0, left: 0, width: 0, height: 0 });
  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px), (max-height: 499px)");
    const updateMobile = () => setMobileViewport(media.matches);
    updateMobile();
    media.addEventListener("change", updateMobile);
    return () => media.removeEventListener("change", updateMobile);
  }, []);
  useEffect(() => {
    if (!searchOpen || !mobileViewport) return;
    const viewport = window.visualViewport;
    const measure = () => setVisibleViewport({
      top: viewport?.offsetTop ?? 0,
      left: viewport?.offsetLeft ?? 0,
      width: viewport?.width ?? window.innerWidth,
      height: viewport?.height ?? window.innerHeight,
    });
    measure();
    window.addEventListener("resize", measure);
    viewport?.addEventListener("resize", measure);
    viewport?.addEventListener("scroll", measure);
    return () => {
      window.removeEventListener("resize", measure);
      viewport?.removeEventListener("resize", measure);
      viewport?.removeEventListener("scroll", measure);
    };
  }, [searchOpen, mobileViewport]);
  return { mobileViewport, visibleViewport };
}

export function LandmarkList({
  landmarks,
  failed,
  onRetry,
  boxSlug,
  currentDir,
  onSelectLandmark,
  searchOpen,
  onCancelSearch,
  order,
  latest,
  orderStatus,
}: {
  landmarks: SwitchLandmark[] | null;
  failed: boolean;
  onRetry: () => void;
  boxSlug: string;
  currentDir: string | null;
  onSelectLandmark: (dir: string) => void;
  searchOpen: boolean;
  onCancelSearch: () => void;
  /** The row order; the caller resolves it to `chat` on a small list. */
  order: LandmarkOrder;
  /** Newest file change by landmark dir, for the `files` order. */
  latest: Readonly<Record<string, number>> | undefined;
  /** One line above the rows while the order is loading or has failed. */
  orderStatus: { text: string; busy: boolean } | null;
}) {
  const [query, setQuery] = useState("");
  const queryRef = useRef("");
  const searchRef = useRef<HTMLInputElement>(null);
  const { mobileViewport, visibleViewport } = useSearchViewport(searchOpen);
  const searchable = isLargeLandmarkList(landmarks);

  useIsomorphicLayoutEffect(() => {
    if (!searchOpen) {
      queryRef.current = "";
      setQuery("");
      return;
    }
    searchRef.current?.focus();
  }, [searchOpen, mobileViewport, searchable]);

  if (landmarks === null) {
    if (failed) return <MenuItem id="bbx-switch-menu-landmarks-retry" onClick={onRetry} keepOpen danger>Couldn&rsquo;t load this menu — Retry</MenuItem>;
    return <StatusMessage busy variant="menu">Loading…</StatusMessage>;
  }

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const updateQuery = (value: string) => {
    queryRef.current = value;
    setQuery(value);
  };
  const ordered = orderLandmarks(landmarks, { order, latest });
  // A query filters out parent rows and folders, so matches show flat, in order.
  const entries: OrderedEntry[] = !searchable || normalizedQuery === ""
    ? ordered
    : ordered.flatMap((entry) => entry.kind === "landmark"
      && `${entry.landmark.label}\n${entry.landmark.dir}`.toLocaleLowerCase().includes(normalizedQuery)
      ? [{ ...entry, depth: 0 }]
      : []);
  const visibleLandmarks = entries.flatMap((entry) => (entry.kind === "landmark" ? [entry.landmark] : []));

  const searchField = searchable && searchOpen ? (
    <div className="px-3 py-2" role="none">
      <TextField
        id="bbx-switch-menu-landmark-search"
        label="Search landmarks"
        inputRef={searchRef}
        hideLabel
        type="search"
        placeholder="Search landmarks"
        value={query}
        onChange={updateQuery}
        onKeyDown={(event) => handleSearchKeyDown(event, { query, setQuery: updateQuery, visibleLandmarks, onSelectLandmark, mobileViewport, onCancelSearch })}
      />
    </div>
  ) : null;

  const rows = (
    <>
      {orderStatus !== null ? <StatusMessage busy={orderStatus.busy} variant="menu">{orderStatus.text}</StatusMessage> : null}
      {entries.map((entry) => {
        if (entry.kind === "folder") return <FolderHeader key={`folder:${entry.key}`} label={entry.label} depth={entry.depth} />;
        const { landmark, depth } = entry;
        const current = currentDir !== null && landmark.dir === currentDir;
        return (
          <MenuItem key={landmark.path} id={landmark === visibleLandmarks[0] ? "bbx-switch-menu-landmark-first" : undefined}
            onClick={() => onSelectLandmark(landmark.dir)} active={current}>
            <span className="flex items-center gap-2 w-full" style={indentStyle(depth)}>
              <CardMark symbol={landmark.symbol} size="sm" boxSlug={boxSlug} fallback="📍" />
              <span className={`min-w-0 truncate${current ? " font-semibold" : ""}`}>{landmark.label}</span>
              {current ? <span className="shrink-0 text-info-dark font-semibold" aria-hidden>✓</span> : null}
              {current ? <span className="sr-only">(current)</span> : null}
              <FreshCount count={landmark.freshCount} />
            </span>
          </MenuItem>
        );
      })}
      {searchable && normalizedQuery !== "" && visibleLandmarks.length === 0
        ? <MenuItem disabled onClick={() => {}}>No landmarks match</MenuItem>
        : null}
    </>
  );

  // On a phone, search takes the whole visible viewport: a fullscreen modal
  // sized to the visual viewport, so the list stays above the iOS keyboard.
  // It renders inside the menu panel, so a press in it is not a press outside
  // the menu; Escape on a row clears the query, then leaves search.
  if (searchable && searchOpen && mobileViewport) {
    return (
      <ModalDialog
        open
        layout="fullscreen"
        label="Search landmarks"
        style={visibleViewport}
        initialFocus="#bbx-switch-menu-landmark-search"
        onCancel={() => {
          if (queryRef.current === "") onCancelSearch();
          else updateQuery("");
        }}
      >
        <div className="flex h-full flex-col text-sm">
          <header className="flex shrink-0 items-center gap-2 border-b border-warm-200 px-3 py-2">
            <div className="min-w-0 flex-1">{searchField}</div>
            <Button id="bbx-switch-menu-landmark-search-cancel" intent="ghost" size="sm" onClick={onCancelSearch}>Cancel</Button>
          </header>
          <div role="group" aria-label="Matching landmarks" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">{rows}</div>
        </div>
      </ModalDialog>
    );
  }

  return <>{searchField}{rows}</>;
}
