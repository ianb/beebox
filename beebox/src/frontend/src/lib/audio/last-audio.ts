/**
 * The tab's answer to agent-initiated `chat-last-audio-request` events (the
 * agent runs `bbx chat get-last-audio`; the server relays the request over the
 * event bus to every connected chat tab).
 *
 * Web voice recordings are staged on the box, and the server answers for
 * those itself (`core/voice-recording/staged-audio.ts`) without relaying. A
 * tab holds no recordings, so it answers "none"; the server treats that answer
 * as tentative.
 *
 * Inside a native shell, recordings made by the NATIVE composer never enter the
 * page, so the request is also relayed to the shell, which holds them on disk
 * and answers the server itself (`native-last-audio-request.ts`,
 * docs/mobile-contract.md §4.9).
 */

import { errorMessage } from "@shared/error-guards";
import { getApiBase } from "../../api-core";
import {
  createNativeLastAudioRequest,
  postNativeLastAudioRequest,
} from "../../components/chat/native-last-audio-request";
import { isNativeShell } from "../../components/chat/native-post";

/**
 * Answer one agent request: hand it to the native shell when there is one, and
 * report that this tab holds no recording. `sessionId` is this tab's own chat
 * session id — `null` when the tab has no assigned session yet.
 */
export async function fulfillLastAudioRequest(
  requestId: string,
  opts: { messageId: string; sessionId: string | null }
): Promise<void> {
  const { messageId, sessionId } = opts;
  // A "none" cannot settle the request early: the server keeps waiting for the
  // full requested timeout, so this tab's "none" does not hide the shell's
  // answer. See docs/mobile-contract.md §4.9.
  if (isNativeShell()) {
    postNativeLastAudioRequest(window, createNativeLastAudioRequest({ requestId, messageId, sessionId }));
  }
  try {
    const res = await fetch(`${getApiBase()}/chat/last-audio/${encodeURIComponent(requestId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ none: true }),
    });
    // 404 is the normal multi-tab outcome: another answer already won.
    if (!res.ok && res.status !== 404) {
      console.warn(`[last-audio] answer rejected: HTTP ${res.status}`);
    }
  } catch (e) {
    console.warn(`[last-audio] answer failed: ${errorMessage(e)}`);
  }
}
