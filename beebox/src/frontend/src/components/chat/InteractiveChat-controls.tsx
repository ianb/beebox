/**
 * Header chrome for InteractiveChat: the schedule countdown pill. It is
 * presentational: it takes props and emits callbacks, holding no chat-machine
 * state of its own.
 */

import { useState, useEffect, useRef } from "react";

import type { ChatSchedule } from "@core/chat/schedules/core.js";
import type { SidecarTab } from "./sidecar-tabs";
import { boxNow } from "../../lib/box-clock";
import { formatDuration } from "@shared/relative-time";
import { CloseButton } from "../ui/CloseButton";

/**
 * Countdown pill showing time remaining for an active schedule.
 */
export function SchedulePill({ schedule, onCancel, onFired }: { schedule: ChatSchedule; onCancel: () => void; onFired?: () => void }) {
  const [remaining, setRemaining] = useState("");
  const firedRef = useRef(false);

  useEffect(() => {
    const update = () => {
      const ms = new Date(schedule.firesAt).getTime() - boxNow();
      if (ms <= 0) {
        setRemaining("now");
        if (!firedRef.current) {
          firedRef.current = true;
          if (onFired !== undefined) onFired();
        }
        return;
      }
      setRemaining(formatDuration(Math.ceil(ms / 1000) * 1000));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [schedule.firesAt, onFired]);

  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/15 text-accent-dark text-xs font-medium border border-accent/30">
      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
      {schedule.label}: {remaining}
      {schedule.alarm ? " 🔔" : null}
      <CloseButton size="sm" ink label="Cancel schedule" onClick={onCancel} className="-my-1.5 -mr-2" />
    </span>
  );
}

export type PanelTab = SidecarTab;
