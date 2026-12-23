/**
 * "Catching up…": the chat's sign that its transcript may be out of date
 * after the page was hidden for a while.
 *
 * Coming back to a chat after a long background (the iOS app suspends its web
 * view; a desktop tab can lose its socket) shows the transcript as it was when
 * the person left. The newer history arrives only after the socket reconnects
 * and the deferred reconnect REFRESH runs (`ws.ts`, `lib/deferred-resync.ts`),
 * which on iOS takes seconds. Until then the chat reads as "the agent did
 * nothing" (issues/bugs/2026-11-01-chat-return-shows-old-transcript-with-no-loading-sign.md).
 *
 * A socket that stayed open while the page was hidden delivered everything, so
 * a return refreshes only when the page may have missed something: hidden at
 * least {@link CATCH_UP_MIN_HIDDEN_MS} and the socket is down, went down while
 * hidden, or goes down within {@link CATCH_UP_WATCH_MS} of the return (a
 * suspended page learns its socket died only after it is shown again, and the
 * keepalive ping takes up to 25 s to notice a dead one). A hide of
 * {@link CATCH_UP_STALE_HIDDEN_MS} or more refreshes regardless.
 *
 * On such a return an idle
 * chat refreshes history over HTTP at once, without waiting for the socket,
 * and marks itself catching up until history lands (the machine's
 * `historySyncs` counts only successful loads, so a failed fetch does not end
 * it) or the live bubble shows new output (trailing half-typed text it
 * hides does not count). The strip shows the label only after
 * {@link CATCH_UP_SHOW_DELAY_MS}, so a near-instant refresh never flashes it.
 * After {@link CATCH_UP_MAX_MS} it ends at the first moment no fetch is in
 * flight.
 */

import { useEffect, useRef, useState } from "react";
import type { ChatEvent } from "../../../../machines/chat-types";
import type { SessionContentBlock } from "../../../../api";
import { visibleStreamText } from "./message-items";
import { chatDisplayPhase, type ChatMachineDisplayPhase, type ChatSnapshotLike } from "./processing-status-display";

/** A hide shorter than this keeps its socket and misses nothing worth a refresh. */
export const CATCH_UP_MIN_HIDDEN_MS = 10_000;
/** After a hide this long, refresh even when the socket reports itself open. */
export const CATCH_UP_STALE_HIDDEN_MS = 5 * 60_000;
/** How long after a return a socket drop still counts as "died while hidden". Covers the keepalive's 15 s ping plus 10 s pong timeout. */
export const CATCH_UP_WATCH_MS = 30_000;
/** A refresh that lands sooner than this shows no label. */
export const CATCH_UP_SHOW_DELAY_MS = 400;
/** After this, stop claiming to catch up once no fetch is in flight. */
const CATCH_UP_MAX_MS = 20_000;

export interface CatchUpState {
  /** When the page was last hidden; null while visible. */
  hiddenAt: number | null;
  /** The socket was down at some moment of the current hide. */
  droppedWhileHidden: boolean;
  /** After a long hide with the socket open: a drop before this time starts a catch-up. */
  watchUntil: number | null;
  /** History has not landed since the last long-hidden return. */
  active: boolean;
  /** CATCH_UP_MAX_MS has passed; end as soon as no fetch is in flight. */
  expired: boolean;
  /** `historySyncs` at the return; a change means history landed. */
  syncsAtReturn: number;
  /** Stream output size at the return; a change means the live stream delivered. */
  progressAtReturn: number;
}

export const initialCatchUpState: CatchUpState = { hiddenAt: null, droppedWhileHidden: false, watchUntil: null, active: false, expired: false, syncsAtReturn: 0, progressAtReturn: 0 };

/** What the policy reads from the chat machine. */
export interface CatchUpChat {
  phase: ChatMachineDisplayPhase;
  /** Visible live-bubble text length plus tool count: what the person can see of the stream. */
  progress: number;
  /** The machine's count of successful history loads. */
  syncs: number;
  /** The chat has a session or a turn in flight, so it has history to fall behind on. */
  tracked: boolean;
  /** The event socket is open. */
  connected: boolean;
}

export type CatchUpInput =
  | { type: "hidden"; at: number; connected: boolean }
  | { type: "visible"; at: number; chat: CatchUpChat }
  | { type: "observe"; at: number; chat: CatchUpChat }
  | { type: "expire"; chat: CatchUpChat };

function fetching(phase: ChatMachineDisplayPhase): boolean {
  return phase === "loading" || phase === "refreshing-turn" || phase === "refreshing-resync";
}

function caughtUp(state: CatchUpState, chat: CatchUpChat): boolean {
  if (chat.syncs !== state.syncsAtReturn) return true;
  if (chat.phase === "streaming" && chat.progress !== state.progressAtReturn) return true;
  return state.expired && !fetching(chat.phase);
}

/**
 * One step of the catch-up policy. `refresh` asks the caller to send REFRESH:
 * only on a long-hidden return to an idle chat. A streaming chat ignores
 * REFRESH, and its own stream resume or watchdog brings it up to date.
 */
export function advanceCatchUp(state: CatchUpState, input: CatchUpInput): { state: CatchUpState; refresh: boolean } {
  switch (input.type) {
    case "hidden":
      return {
        state: {
          ...state,
          hiddenAt: state.hiddenAt ?? input.at,
          droppedWhileHidden: (state.hiddenAt !== null && state.droppedWhileHidden) || !input.connected,
          watchUntil: null,
        },
        refresh: false,
      };
    case "visible": {
      if (state.hiddenAt === null) return { state, refresh: false };
      const hiddenFor = input.at - state.hiddenAt;
      const shown = { ...state, hiddenAt: null, droppedWhileHidden: false };
      if (hiddenFor < CATCH_UP_MIN_HIDDEN_MS || !input.chat.tracked) return { state: shown, refresh: false };
      const mayHaveMissed = !input.chat.connected || state.droppedWhileHidden || hiddenFor >= CATCH_UP_STALE_HIDDEN_MS;
      if (mayHaveMissed) return beginCatchUp(input.chat);
      return { state: { ...shown, watchUntil: input.at + CATCH_UP_WATCH_MS }, refresh: false };
    }
    case "observe": {
      let next = state;
      if (next.hiddenAt !== null && !input.chat.connected && !next.droppedWhileHidden) next = { ...next, droppedWhileHidden: true };
      if (next.watchUntil !== null) {
        if (input.at > next.watchUntil) next = { ...next, watchUntil: null };
        else if (!input.chat.connected && input.chat.tracked) return beginCatchUp(input.chat);
      }
      return settle(next, input.chat);
    }
    case "expire":
      return settle(state.active ? { ...state, expired: true } : state, input.chat);
  }
}

/** Start a catch-up now; an idle chat is asked to refresh. */
function beginCatchUp(chat: CatchUpChat): { state: CatchUpState; refresh: boolean } {
  return {
    state: { hiddenAt: null, droppedWhileHidden: false, watchUntil: null, active: true, expired: false, syncsAtReturn: chat.syncs, progressAtReturn: chat.progress },
    refresh: chat.phase === "idle",
  };
}

/** End an active catch-up once history or the live stream has delivered. */
function settle(state: CatchUpState, chat: CatchUpChat): { state: CatchUpState; refresh: boolean } {
  if (!state.active) return { state, refresh: false };
  return { state: caughtUp(state, chat) ? { ...state, active: false } : state, refresh: false };
}

/** True while the chat should show "Catching up…". */
export function useCatchUp(chat: CatchUpChat & { send: (event: ChatEvent) => void }): boolean {
  const { phase, progress, syncs, tracked, connected, send } = chat;
  const stateRef = useRef<CatchUpState>(initialCatchUpState);
  const latestRef = useRef({ chat: { phase, progress, syncs, tracked, connected }, send });
  const [active, setActive] = useState(false);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const current = { phase, progress, syncs, tracked, connected };
    latestRef.current = { chat: current, send };
    const step = advanceCatchUp(stateRef.current, { type: "observe", at: Date.now(), chat: current });
    stateRef.current = step.state;
    setActive(step.state.active);
    if (step.refresh) send({ type: "REFRESH" });
  }, [phase, progress, syncs, tracked, connected, send]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onChange = () => {
      const latest = latestRef.current;
      const step = advanceCatchUp(stateRef.current, document.visibilityState === "hidden"
        ? { type: "hidden", at: Date.now(), connected: latest.chat.connected }
        : { type: "visible", at: Date.now(), chat: latest.chat });
      stateRef.current = step.state;
      setActive(step.state.active);
      if (step.refresh) latest.send({ type: "REFRESH" });
    };
    if (document.visibilityState === "hidden") onChange();
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  useEffect(() => {
    setShown(false);
    if (!active) return;
    const showId = setTimeout(() => setShown(true), CATCH_UP_SHOW_DELAY_MS);
    const expireId = setTimeout(() => {
      stateRef.current = advanceCatchUp(stateRef.current, { type: "expire", chat: latestRef.current.chat }).state;
      setActive(stateRef.current.active);
    }, CATCH_UP_MAX_MS);
    return () => {
      clearTimeout(showId);
      clearTimeout(expireId);
    };
  }, [active]);

  return active && shown;
}

/** {@link useCatchUp} fed from the chat machine's snapshot. */
export function useChatCatchUp(opts: {
  snapshot: ChatSnapshotLike & { context: { sessionId: string | null; streamText: string; streamTools: readonly SessionContentBlock[]; historySyncs: number } };
  send: (event: ChatEvent) => void;
  /** The event socket is open (`useBusSubscription`'s `connected`). */
  connected: boolean;
}): boolean {
  const { context } = opts.snapshot;
  const phase = chatDisplayPhase(opts.snapshot);
  return useCatchUp({
    phase,
    progress: visibleStreamText(context).length + context.streamTools.length,
    syncs: context.historySyncs,
    tracked: context.sessionId !== null || phase !== "idle",
    connected: opts.connected,
    send: opts.send,
  });
}
