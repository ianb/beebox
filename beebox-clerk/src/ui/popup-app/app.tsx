import { useCallback, useEffect, useState } from "react";
import { getActiveBox, isBoxEnabled, type ClerkConfig, type EnabledBox } from "../../domain/config.js";
import { loadConfig } from "../../platform/config-storage.js";
import { detectBoxOnActiveTab } from "../../platform/detect-box.js";
import { activateBox, disableBox, enableBox, reorderBox } from "../../platform/enable-box.js";
import { findNewerBuild, reloadExtension } from "../../platform/newer-build.js";
import { openBox } from "../../platform/open-box.js";
import { ActionsPanel } from "./actions-panel.js";
import { BoxList } from "./box-list.js";

export function PopupApp() {
  const [config, setConfig] = useState<ClerkConfig | null>(null);
  const [detected, setDetected] = useState<EnabledBox | null>(null);
  // Edit mode gates the destructive/reordering controls, so a stray click in
  // the normal list can't disable a box (there's no undo).
  const [editing, setEditing] = useState(false);
  const [newerBuild, setNewerBuild] = useState<string | null>(null);

  useEffect(() => {
    loadConfig().then(setConfig).catch((err: unknown) => {
      console.error("[clerk] failed to load config:", err);
    });
    detectBoxOnActiveTab().then(setDetected).catch((err: unknown) => {
      console.error("[clerk] failed to detect box on active tab:", err);
    });
    findNewerBuild().then(setNewerBuild).catch((err: unknown) => {
      // The manifest is briefly missing while a build writes it.
      console.warn("[clerk] could not read the build on disk:", err);
    });
  }, []);

  const handleEnable = useCallback(() => {
    if (detected === null) return;
    // enableBox calls permissions.request first — it must stay inside the
    // click gesture, so no awaits before this call.
    enableBox(detected)
      .then((next) => {
        if (next !== null) setConfig(next);
      })
      .catch((err: unknown) => {
        console.error("[clerk] failed to enable box:", err);
      });
  }, [detected]);

  const handleActivate = useCallback((boxUrl: string) => {
    activateBox(boxUrl).then(setConfig).catch((err: unknown) => {
      console.error("[clerk] failed to activate box:", err);
    });
  }, []);

  const handleDisable = useCallback((boxUrl: string) => {
    disableBox(boxUrl).then(setConfig).catch((err: unknown) => {
      console.error("[clerk] failed to disable box:", err);
    });
  }, []);

  const handleMove = useCallback((move: { boxUrl: string; delta: -1 | 1 }) => {
    reorderBox(move).then(setConfig).catch((err: unknown) => {
      console.error("[clerk] failed to reorder boxes:", err);
    });
  }, []);

  const handleOpen = useCallback((boxUrl: string) => {
    openBox(boxUrl)
      .then(() => {
        window.close(); // the popup has served its purpose once the tab is up
      })
      .catch((err: unknown) => {
        console.error("[clerk] failed to open box:", err);
      });
  }, []);

  const toggleEditing = useCallback(() => {
    setEditing((wasEditing) => !wasEditing);
  }, []);

  if (config === null) {
    return <div className="w-80 p-4 text-sm text-gray-500">Loading…</div>;
  }

  const showOffer = detected !== null && !isBoxEnabled(config, detected.boxUrl);
  const activeBox = getActiveBox(config);

  return (
    <div className="w-80 p-4">
      <PopupHeader
        editing={editing}
        canEdit={config.boxes.length > 0}
        onToggleEditing={toggleEditing}
      />
      {newerBuild !== null ? <NewerBuildNotice build={newerBuild} /> : null}
      {showOffer ? (
        <EnableOffer box={detected} onEnable={handleEnable} />
      ) : null}
      {/* Above the box list: the primary action must not move as boxes pile up. */}
      {activeBox !== null ? <ActionsPanel box={activeBox} /> : null}
      {config.boxes.length > 0 ? (
        <BoxList
          boxes={config.boxes}
          activeBoxUrl={config.activeBoxUrl}
          editing={editing}
          handlers={{
            onActivate: handleActivate,
            onDisable: handleDisable,
            onMove: handleMove,
            onOpen: handleOpen,
          }}
        />
      ) : null}
      {config.boxes.length === 0 && !showOffer ? (
        <p className="text-sm text-gray-600">
          No box enabled yet. Open one of your Bee Box pages and this
          popup will offer to enable it.
        </p>
      ) : null}
    </div>
  );
}

function NewerBuildNotice({ build }: { build: string }) {
  return (
    <p className="mb-3 text-sm text-gray-700">
      Clerk has a newer build ({build}).{" "}
      <button type="button" onClick={reloadExtension} className="underline">
        Reload Clerk
      </button>
    </p>
  );
}

interface PopupHeaderProps {
  editing: boolean;
  canEdit: boolean;
  onToggleEditing: () => void;
}

function PopupHeader({ editing, canEdit, onToggleEditing }: PopupHeaderProps) {
  const openSettings = useCallback(() => {
    chrome.runtime.openOptionsPage().catch((err: unknown) => {
      console.error("[clerk] failed to open settings:", err);
    });
  }, []);

  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h1 className="text-lg font-semibold">Bee Box Clerk</h1>
      <div className="flex shrink-0 items-center gap-1">
        {canEdit ? (
          <button type="button"
            onClick={onToggleEditing}
            className={`rounded px-2 py-1 text-xs font-medium ${
              editing ? "bg-teal-600 text-white hover:bg-teal-700" : "text-gray-500 hover:bg-gray-100 hover:text-gray-700"
            }`}
            title={editing ? "Stop editing the box list" : "Reorder or remove boxes"}
          >
            {editing ? "Done" : "Edit"}
          </button>
        ) : null}
        <button type="button"
          onClick={openSettings}
          className="rounded px-1 text-gray-400 hover:text-gray-700"
          title="Settings"
          aria-label="Settings"
        >
          <GearIcon />
        </button>
      </div>
    </div>
  );
}

function GearIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M8.34 1.5a1 1 0 0 0-.98.8l-.2 1.02a6.5 6.5 0 0 0-1.2.7l-.98-.34a1 1 0 0 0-1.19.45l-1.16 2a1 1 0 0 0 .21 1.25l.78.68a6.6 6.6 0 0 0 0 1.38l-.78.68a1 1 0 0 0-.21 1.25l1.16 2a1 1 0 0 0 1.19.45l.98-.34c.37.28.77.51 1.2.7l.2 1.02a1 1 0 0 0 .98.8h2.32a1 1 0 0 0 .98-.8l.2-1.02c.43-.19.83-.42 1.2-.7l.98.34a1 1 0 0 0 1.19-.45l1.16-2a1 1 0 0 0-.21-1.25l-.78-.68a6.6 6.6 0 0 0 0-1.38l.78-.68a1 1 0 0 0 .21-1.25l-1.16-2a1 1 0 0 0-1.19-.45l-.98.34a6.5 6.5 0 0 0-1.2-.7l-.2-1.02a1 1 0 0 0-.98-.8H8.34ZM10 13a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

interface EnableOfferProps {
  box: EnabledBox;
  onEnable: () => void;
}

function EnableOffer({ box, onEnable }: EnableOfferProps) {
  return (
    <div className="mb-3 rounded border border-teal-300 bg-teal-50 p-3">
      <div className="text-sm">
        This page is the box <span className="font-medium">{box.title}</span>.
      </div>
      <div className="truncate text-xs text-gray-500">{box.boxUrl}</div>
      <button type="button"
        onClick={onEnable}
        className="mt-2 w-full rounded bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700"
      >
        Enable this box
      </button>
    </div>
  );
}
