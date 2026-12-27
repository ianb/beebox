/**
 * The line above the composer while the wake word is on for this device. It
 * says that the microphone is open, or why the phrase would not be heard, and
 * it runs the listener. `view.tsx` loads it only when the setting is on.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAgentReadiness } from "../../../../../hooks/useAgentReadiness";
import { getTTSClient } from "../../../../../lib/audio/tts-client/client";
import { WakeListener, type WakeStatus } from "../../../../../lib/audio/wake-word/listener/wake-listener";
import { WAKE_PHRASES, type WakePhrase } from "../../../../../lib/audio/wake-word/phrases";
import type { Wake } from "../../../../../lib/audio/wake-word/wake";
import { callEngine } from "../../../../../lib/call/engine";
import { trpcClient } from "../../../../../lib/trpc/client";
import { InlineAction } from "../../../../ui/InlineAction";

export interface WakeWordLineProps {
  phrase: WakePhrase;
  /** The composer's own microphone is in use, or about to be. */
  dictating: boolean;
  /** Something covers the chat, so dictation started here would not be seen. */
  covered: boolean;
  onWake: (wake: Wake) => void;
}

function statusText(status: Exclude<WakeStatus, "idle">, label: string): string {
  switch (status) {
    case "loading": return "Wake word is loading…";
    case "listening": return `Mic on. Say “${label}”. Audio stays on this device until then.`;
    case "box-speaking": return "Mic on. The wake word waits while the box speaks.";
    case "another-tab": return "Another tab has the microphone. The wake word waits.";
    case "needs-touch": return "Mic on, but this browser needs a tap before the wake word works.";
    case "denied": return "Wake word is off: this browser blocks the microphone.";
    case "no-microphone": return "Wake word is off: no microphone found.";
    case "failed": return "Wake word is not working.";
    case "too-slow": return "Wake word is off: this device is too slow for it.";
  }
}

/** One line in the box's client debug log per wake, so the agent can look back at false ones. */
function logWake(phrase: string, score: number): void {
  trpcClient.debugLog.submit
    .mutate({ entries: [{ level: "info", message: `[wake-word] heard "${phrase}" (score ${score.toFixed(2)}) — dictation started` }] })
    .catch((e: unknown) => { console.warn("[wake-word] could not log the wake:", e); });
}

/** Whether a phrase could start dictation that the person sees: not in a call, and with an agent to talk to. */
function useChatReady(): boolean {
  const { ui } = useSyncExternalStore(callEngine.subscribe, callEngine.getSnapshot);
  const readiness = useAgentReadiness();
  return ui.phase !== "joining" && ui.phase !== "in-call" && readiness.data?.anyReady !== false;
}

export function WakeWordLine({ phrase, dictating, covered, onWake }: WakeWordLineProps) {
  const ready = useChatReady() && !covered;
  const [status, setStatus] = useState<WakeStatus>("idle");
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const listenerRef = useRef<WakeListener | null>(null);
  const onWakeRef = useRef(onWake);
  useEffect(() => { onWakeRef.current = onWake; });

  useEffect(() => {
    const listener = new WakeListener({
      phrase,
      onStatus: setStatus,
      onWake: (wake, score) => {
        logWake(wake.phrase, score);
        onWakeRef.current(wake);
      },
    });
    listenerRef.current = listener;
    const stopFollowingSpeech = getTTSClient().onPlayingChange((playing) => listener.setSounding(playing));
    const onTouch = () => listener.touched();
    const onDevices = () => listener.retry();
    window.addEventListener("pointerdown", onTouch);
    window.addEventListener("keydown", onTouch);
    // Absent on an insecure origin, where there is no microphone either.
    const devices = "mediaDevices" in navigator ? navigator.mediaDevices : null;
    devices?.addEventListener("devicechange", onDevices);
    return () => {
      listenerRef.current = null;
      stopFollowingSpeech();
      window.removeEventListener("pointerdown", onTouch);
      window.removeEventListener("keydown", onTouch);
      devices?.removeEventListener("devicechange", onDevices);
      listener.dispose();
    };
  }, [phrase]);

  useEffect(() => {
    const follow = () => {
      const nowVisible = document.visibilityState === "visible";
      setVisible(nowVisible);
      // Permission may have been changed in the browser's settings meanwhile.
      if (nowVisible) listenerRef.current?.retry();
    };
    document.addEventListener("visibilitychange", follow);
    return () => document.removeEventListener("visibilitychange", follow);
  }, []);

  useEffect(() => {
    listenerRef.current?.setWanted(visible && ready && !dictating);
  }, [phrase, visible, ready, dictating]);

  if (status === "idle") return null;
  const canRetry = status === "failed" || status === "too-slow" || status === "denied";
  return (
    <div role="status" className="px-3 py-1 text-xs text-warm-700">
      {statusText(status, WAKE_PHRASES[phrase].label)}
      {canRetry ? <>{"  "}<InlineAction material={false} id="bbx-wake-word-retry" intent="subtle" onClick={() => listenerRef.current?.retry()}>Try again</InlineAction></> : null}
    </div>
  );
}
