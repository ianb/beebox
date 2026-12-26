/** Small pieces of the call engine (`engine.ts`): the mic and camera, signals, and leaving a membership explicitly. */

import { trpcClient } from "../trpc/client";
import type { SignalData } from "./peer-link";

const MIC: MediaStreamConstraints = { audio: { echoCancellation: true, noiseSuppression: true } };

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The mic track, or null when denied; any other failure is the same to the person: no mic. */
export async function openMic(): Promise<MediaStreamTrack | null> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia(MIC);
    return stream.getAudioTracks()[0] ?? null;
  } catch (e) {
    console.warn(`[call] microphone unavailable: ${errorText(e)}`);
    return null;
  }
}

/** The camera track, or null when denied or missing. */
export async function openCamera(): Promise<MediaStreamTrack | null> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    return stream.getVideoTracks()[0] ?? null;
  } catch (e) {
    console.warn(`[call] camera unavailable: ${errorText(e)}`);
    return null;
  }
}

/** Send one connection signal to another member. Never rejects. */
export async function signalPeer(signal: { sessionId: string; callId: string; peerId: string; to: string; data: SignalData }): Promise<void> {
  try {
    await trpcClient.chatCall.signal.mutate(signal);
  } catch (e) {
    console.warn(`[call] signal to ${signal.to} failed: ${errorText(e)}`);
  }
}

/** Leave by mutation as well as by ending the subscription: tRPC can drop an early stop. Never rejects. */
export async function leaveMembership(member: { sessionId: string; callId: string; peerId: string }): Promise<void> {
  try {
    await trpcClient.chatCall.leave.mutate(member);
  } catch (e) {
    console.warn(`[call] leave failed: ${errorText(e)}`);
  }
}
