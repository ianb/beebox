/**
 * The voice chip: a Menu-triggered chip whose face shows
 * mute/transcribing state, and whose menu holds the I/O voice controls (Mute
 * speech, Voice settings; plan:chat-header-chips). Model selection belongs to
 * the session chip; this chip is purely I/O. Since Track C2 of
 * plan:top-nav-ia it renders in the app bar's chip slot rather than
 * a chat header row; the chip itself is unchanged.
 *
 * `VoiceChipFace` is exported separately so it can be rendered in a test
 * (src/frontend/test/components/chat/VoiceChip/view.voice-chip-face.test.ts) without the Menu/router
 * context the full chip needs.
 */

import { isDiarizedHqService, type HqTranscriptionService } from "@shared/transcription-services";
import { memo, useState, type ReactNode } from "react";
import { Menu } from "../../ui/Menu";
import { MenuItem, MenuDivider } from "../../ui/menu-item";
import { trpc } from "../../../lib/trpc/client";
import { toastError } from "../../ui/toast-store";
import { voiceChipLabel } from "./voice-chip-label";
import {
  VoiceMenuBody, transcriptionServiceLabel, hqTranscriptionServiceLabel,
  type TranscriptionServiceOption, type HqTranscriptionOption, type TtsBackendOption,
  type ServiceCapabilities,
} from "./panels";
import { useVoiceCapabilities } from "./capabilities";
import { DEVICE_OPTION_SUMMARY } from "./device-speech-option";
import { setLiveEngine, speechRecognitionCtor, storedLiveEngine, useLiveEngine, type LiveEngine } from "../../../lib/audio/live-engine";
import { VoiceNoticeList, useVoiceNotices } from "./VoiceNotices";
import { ConversationIcon, SpeakerIcon } from "./icons";
import { VoiceChipButtonFace } from "../../app-bar-faces/VoiceChipButtonFace";
import { LiveDot } from "../../ui/LiveDot";

// Single-panel submenu pattern (see SessionChip.tsx): the dropdown swaps which
// set of rows it renders rather than spawning a flyout. Resets to "root"
// when the dropdown closes.
type VoiceChipPanel = "root" | "voice";

/** Every dictated message gets the HQ pass, so a speaker-labelling HQ service diarizes all of them. */
export function voiceChipDiarizationEnabled(hqService: HqTranscriptionService | null): boolean {
  return hqService !== null && isDiarizedHqService(hqService);
}

export interface VoiceChipFaceState {
  muted: boolean;
  hqInFlight: boolean;
  diarizationEnabled?: boolean;
  /** A voice notice is waiting in the menu (see `VoiceNotices.tsx`). */
  alert?: boolean;
}

/**
 * One continuous drawing: the person, the bot, and how the bot answers.
 * Diarization replaces the person with a group without changing the answer
 * marks. The whole chip remains one menu trigger.
 */
export function VoiceChipFace(props: VoiceChipFaceState) {
  const { muted, hqInFlight, alert, diarizationEnabled = false } = props;
  return (
    <span
      className="inline-flex items-center gap-1.5"
      data-voice-muted={muted}
      data-voice-diarization={diarizationEnabled}
    >
      <ConversationIcon muted={muted} diarizationEnabled={diarizationEnabled} />
      {hqInFlight ? (
        <>
          {/* The word costs about 70px, and at phone width the bar has none to
              spare (`issues/bugs/2026-09-15-mobile-app-bar-crowds-place-label.md`).
              Below `sm:` the same fact is a pulse on the chip; the accessible
              name says "transcribing" at every width either way. */}
          <LiveDot size="sm" className="sm:hidden" />
          <span className="hidden sm:inline text-xs">transcribing…</span>
        </>
      ) : null}
      {alert === true ? <span aria-hidden="true" className="w-2 h-2 rounded-full bg-warning" /> : null}
    </span>
  );
}

interface VoiceChipBodyProps {
  panel: VoiceChipPanel;
  muted: boolean;
  onToggleMute: () => void;
  onOpenVoice: () => void;
  onBackToRoot: () => void;
  deviceEngine: LiveEngine;
  currentService: string | null;
  onSelectTranscriptionService: (service: TranscriptionServiceOption) => void;
  currentHqService: string | null;
  onSelectHqTranscriptionService: (hqService: HqTranscriptionOption) => void;
  currentTtsBackend: string | null;
  onSelectTtsBackend: (backend: TtsBackendOption) => void;
  capabilities: ServiceCapabilities | undefined;
}

/**
 * Exhaustive panel dispatch — a `switch` with no `default:` (the frontend
 * `.tsx` rule bans `default:` cases outright; TypeScript's
 * switch-exhaustiveness check still catches an unhandled new
 * `VoiceChipPanel` member at compile time without one).
 */
function VoiceChipBody(props: VoiceChipBodyProps): ReactNode {
  const {
    panel, muted, onToggleMute, onOpenVoice, onBackToRoot,
    deviceEngine, currentService, onSelectTranscriptionService, currentHqService,
    onSelectHqTranscriptionService, currentTtsBackend, onSelectTtsBackend,
    capabilities,
  } = props;
  switch (panel) {
    case "root":
      return (
        <>
          <VoiceNoticeList />
          <MenuItem id="bbx-voice-mute" onClick={onToggleMute} icon={<SpeakerIcon muted={muted} />}>
            {muted ? "✓ " : ""}Mute speech
          </MenuItem>
          <MenuDivider />
          <MenuItem id="bbx-voice-settings" onClick={onOpenVoice} keepOpen>
            <span className="flex justify-between gap-2 w-full">
              <span className="min-w-0">
                Voice settings
                <span className="block text-xs text-warm-700 truncate">
                  Live: {deviceEngine === "browser" ? DEVICE_OPTION_SUMMARY : transcriptionServiceLabel(currentService)}
                </span>
                <span className="block text-xs text-warm-700 truncate">
                  HQ: {hqTranscriptionServiceLabel(currentHqService)}
                </span>
              </span>
              <span className="text-warm-600">›</span>
            </span>
          </MenuItem>
        </>
      );
    case "voice":
      return (
        <VoiceMenuBody
          onBack={onBackToRoot}
          deviceEngine={deviceEngine}
          currentService={currentService}
          onSelectTranscriptionService={onSelectTranscriptionService}
          currentHqService={currentHqService}
          onSelectHqTranscriptionService={onSelectHqTranscriptionService}
          currentTtsBackend={currentTtsBackend}
          onSelectTtsBackend={onSelectTtsBackend}
          capabilities={capabilities}
        />
      );
  }
}

export interface VoiceChipProps {
  canManageDefaults: boolean;
  muted: boolean;
  onToggleMute: () => void;
  hqInFlight: boolean;
}

/**
 * The voice dropdown menu, now portaled into the app bar's chip slot
 * (`ChatBarChrome`, Track C2 of plan:top-nav-ia) rather than
 * rendered in a chat header row. `React.memo` because the publishing tree
 * re-renders on every streaming token and the bar must not — its props
 * are primitives and `useCallback`s, so the memo holds.
 */
export const VoiceChip = memo(function VoiceChip({
  canManageDefaults,
  muted,
  onToggleMute,
  hqInFlight,
}: VoiceChipProps) {
  const utils = trpc.useUtils();
  const transcriptionConfigQuery = trpc.transcription.config.useQuery();
  // Neither mutation is applied optimistically — `currentService`/
  // `currentHqService` below come straight from the query, so a rejection
  // needs no local rollback, only a surfaced failure (the query stays as-is
  // on error, since it's never invalidated).
  const setTranscriptionService = trpc.transcription.setService.useMutation({
    onSuccess: () => { void utils.transcription.config.invalidate(); },
    onError: (e) => { toastError("Failed to switch the live transcription service", { cause: e }); },
  });
  const setHqTranscriptionService = trpc.transcription.setHqService.useMutation({
    onSuccess: (result) => {
      void utils.transcription.config.invalidate();
      if (result.warning !== null) toastError(result.warning);
    },
    onError: (e) => { toastError("Failed to switch the HQ transcription service", { cause: e }); },
  });
  const ttsConfigQuery = trpc.tts.config.useQuery();
  const setTtsBackend = trpc.tts.setBackend.useMutation({
    onSuccess: (result) => {
      void utils.tts.config.invalidate();
      if (result.warning !== null) toastError(result.warning);
    },
    onError: (e) => { toastError("Failed to switch the speaking-voice backend", { cause: e }); },
  });
  const capabilities = useVoiceCapabilities(canManageDefaults);
  const currentService = transcriptionConfigQuery.data?.service ?? null;
  const currentHqService = transcriptionConfigQuery.data?.hqService ?? null;
  const currentTtsBackend = ttsConfigQuery.data?.backend ?? null;

  const deviceEngine = useLiveEngine();
  // A box service row means "this device uses the box's service": store that
  // choice first, so the on-device default no longer applies, then change the
  // box-wide service if needed. A browser that has no on-device engine and no
  // stored choice has nothing to store, so its storage cannot block the change.
  const onSelectTranscriptionService = (service: TranscriptionServiceOption) => {
    const stored = storedLiveEngine();
    const needsChoice = stored === "browser" || (stored === null && speechRecognitionCtor() !== null);
    if (needsChoice && !setLiveEngine("service")) {
      toastError("This browser would not save the choice");
      return;
    }
    if (currentService === service) return;
    setTranscriptionService.mutate({ service });
  };

  const onSelectHqTranscriptionService = (hqService: HqTranscriptionOption) => {
    if (currentHqService === hqService) return;
    setHqTranscriptionService.mutate({ hqService });
  };

  const onSelectTtsBackend = (backend: TtsBackendOption) => {
    if (currentTtsBackend === backend) return;
    setTtsBackend.mutate({ backend });
  };

  const [panel, setPanel] = useState<VoiceChipPanel>("root");
  const alert = useVoiceNotices().length > 0;
  const diarizationEnabled = voiceChipDiarizationEnabled(currentHqService);
  const label = voiceChipLabel({ muted, hqInFlight, diarizationEnabled }) + (alert ? " — voice notice" : "");

  return (
    <Menu
      align="right"
      // Slightly wider than the menu default so the scope controls remain
      // compact without making the menu dominate a narrow viewport.
      width="w-[min(18rem,calc(100vw-1rem))]"
      pageIndex={panel === "root" ? 0 : 1}
      onClose={() => setPanel("root")}
      trigger={({ toggle, ariaProps }) => (
        <VoiceChipButtonFace label={label} onClick={toggle} ariaProps={ariaProps}>
          <VoiceChipFace muted={muted} hqInFlight={hqInFlight} alert={alert} diarizationEnabled={diarizationEnabled} />
        </VoiceChipButtonFace>
      )}
    >
      <VoiceChipBody
        panel={panel}
        muted={muted}
        onToggleMute={onToggleMute}
        onOpenVoice={() => { setPanel("voice"); capabilities.refetch(); }}
        onBackToRoot={() => setPanel("root")}
        deviceEngine={deviceEngine}
        currentService={currentService}
        onSelectTranscriptionService={onSelectTranscriptionService}
        currentHqService={currentHqService}
        onSelectHqTranscriptionService={onSelectHqTranscriptionService}
        currentTtsBackend={currentTtsBackend}
        onSelectTtsBackend={onSelectTtsBackend}
        capabilities={capabilities.data}
      />
    </Menu>
  );
});
