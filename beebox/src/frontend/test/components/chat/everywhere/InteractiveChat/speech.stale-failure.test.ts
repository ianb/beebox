// # A failed chunk of one reply is not shown on the next
//
// Automatic speech is queued while its reply streams, before the reply has a
// message id, so the chat shows its progress on the newest reply. A failure
// stays after playback ends. It used to stay until the next speech played, so
// with the chat muted it moved to every later reply
// (issue 2026-11-13-speech-is-synthesized-while-the-chat-is-muted).

// First, and bare: the audio modules read the window as they load.
import { mount } from "../../../../helpers/dom-harness.js";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { createElement as h, useState } from "react";
import { useSpeechDispatch } from "../../../../../src/components/chat/everywhere/InteractiveChat/speech.js";
import type { SpeechPlayback } from "../../../../../src/hooks/useSpeechPlayback.js";
import { getTTSClient } from "../../../../../src/lib/audio/tts-client/client.js";

const segment = { text: "Hello.", displayText: "Hello.", hasTextBefore: false };

/** A chat whose one spoken chunk, played under `messageId`, has just failed. */
async function chatWithFailure(t: Test, messageId: string) {
  t.intercept(getTTSClient(), "speak", { value: () => Promise.reject(new Error("rate limit")) });
  t.capture(console, "error");
  let playback: SpeechPlayback | undefined;
  let showChat: ((next: { value: string; key: string }) => void) | undefined;
  function Chat() {
    const [chat, setChat] = useState({ value: "idle", key: "chat-1" });
    showChat = setChat;
    playback = useSpeechDispatch({
      conversationKey: chat.key,
      snapshot: { value: chat.value, context: { streamText: "" } },
      composerSnapshot: { context: { turnTaking: false }, matches: () => false },
      composerSend: () => {},
    }).speechPlayback;
    return null;
  }
  const view = await mount(h(Chat));
  t.teardown(() => view.unmount());
  await view.act(() => playback?.playSegments({ messageId, segments: [segment] }));
  await eventually(() => playback?.isPlaying === false && playback.statusMessageId !== null, { label: "speech failed" });
  return {
    show: (next: { value: string; key: string }) => view.act(() => showChat?.(next)),
    status: () => ({ on: playback?.statusMessageId, states: playback?.segmentStates, reasons: playback?.segmentFailures }),
  };
}

const FAILED = { states: { "0": "failed" }, reasons: { "0": "rate limit" } } as const;
const NONE = { on: null, states: {}, reasons: {} };

void test("the failure goes when the next reply starts, though that reply plays nothing", async (t) => {
  const chat = await chatWithFailure(t, "stream-flush-1-0");
  t.check(chat.status(), { on: "stream-flush-1-0", ...FAILED });
  await chat.show({ value: "streaming", key: "chat-1" });
  t.check(chat.status(), NONE);
});

void test("the failure does not follow the person into another chat", async (t) => {
  const chat = await chatWithFailure(t, "stream-flush-1-0");
  await chat.show({ value: "idle", key: "chat-2" });
  t.check(chat.status(), NONE);
});

// A replay names its message, so its failure stays on that message.
void test("a replayed message keeps its failure when another reply starts", async (t) => {
  const chat = await chatWithFailure(t, "a1");
  await chat.show({ value: "streaming", key: "chat-1" });
  t.check(chat.status(), { on: "a1", ...FAILED });
});
