/**
 * The one-time offer to download Chrome's on-device speech pack
 * (plan:live-text-default, Track 4). A segment that used the box's service
 * only because the pack is missing makes the offer eligible; the banner
 * (`components/chat/everywhere/InteractiveChat/OnDeviceOffer.tsx`) shows it once per device,
 * after a segment ends, and keeps it for the rest of the page.
 */

import { useSyncExternalStore } from "react";

const OFFERED_KEY = "bbx:live-engine-offer";

/** `hidden` until shown; `closed` once answered on this page. */
export type OnDeviceOfferPhase = "hidden" | "offer" | "downloading" | "ready" | "closed";

interface OfferState {
  eligible: boolean;
  phase: OnDeviceOfferPhase;
}

let state: OfferState = { eligible: false, phase: "hidden" };
const listeners = new Set<() => void>();

function update(next: Partial<OfferState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** A segment used the service by default while the pack could be downloaded. */
export function noteOnDeviceOfferEligible(): void {
  if (!state.eligible) update({ eligible: true });
}

export function setOnDeviceOfferPhase(phase: OnDeviceOfferPhase): void {
  if (state.phase !== phase) update({ phase });
}

/** Whether this device has been shown the offer before. Unreadable storage counts as shown, so a broken store cannot nag. */
export function onDeviceOfferShownBefore(): boolean {
  try {
    return window.localStorage.getItem(OFFERED_KEY) !== null;
  } catch (e) {
    console.warn("[realtime-transcription] Cannot read the on-device offer mark:", e);
    return true;
  }
}

export function markOnDeviceOfferShown(): void {
  try {
    window.localStorage.setItem(OFFERED_KEY, "shown");
  } catch (e) {
    console.warn("[realtime-transcription] Cannot save the on-device offer mark:", e);
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useOnDeviceOffer(): OfferState {
  return useSyncExternalStore(subscribe, () => state);
}
