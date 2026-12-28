// # Audio-review report route
//
// Tests for `bbx chat retranscribe`/`bbx chat ask-about-audio`'s report-back
// (retranscription-in-chat plan, Track 2): `POST /api/chat/audio-review` and
// the pure report-building/skip logic the CLI call sites use before posting.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { makeTestServer } from "../../../helpers/test-route-server.js";
import {
  buildRetranscriptionReport,
  buildConsultedReport,
  retranscriptionFooter,
} from "../../../../src/cli/commands/chat/audio-report.js";

// ## Route: a valid retranscription body emits `chat-retranscription`
void test("Route: a valid retranscription body emits `chat-retranscription`", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const gotEvent = new Promise((resolve) => {
    ctx.eventBus.subscribe({ listener: (e) => {
      if (e.event === "chat-retranscription") resolve(e.data);
    }});
  });
  const res = await ctx.request({
    method: "POST",
    url: "/api/chat/audio-review",
    payload: {
      kind: "retranscription",
      sessionId: "sess-1",
      messageId: "msg-1",
      newText: "remember to water the plants",
      service: "whisper",
      diarized: false,
      recordedAt: "2026-06-11T12:00:00Z",
    },
  });
  t.check(res, { statusCode: 200, body: { ok: true } });
  t.check(await gotEvent, {
    sessionId: "sess-1",
    messageId: "msg-1",
    newText: "remember to water the plants",
    service: "whisper",
    diarized: false,
    recordedAt: "2026-06-11T12:00:00Z",
  });
});

// ## Route: a valid consulted body emits `chat-audio-consulted`
void test("Route: a valid consulted body emits `chat-audio-consulted`", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const gotEvent = new Promise((resolve) => {
    ctx.eventBus.subscribe({ listener: (e) => {
      if (e.event === "chat-audio-consulted") resolve(e.data);
    }});
  });
  const res = await ctx.request({
    method: "POST",
    url: "/api/chat/audio-review",
    payload: {
      kind: "consulted",
      sessionId: "sess-2",
      messageId: "msg-2",
      command: "ask-about-audio",
      question: "did I say can or cannot?",
    },
  });
  t.check(res, { statusCode: 200, body: { ok: true } });
  t.check(await gotEvent, {
    sessionId: "sess-2",
    messageId: "msg-2",
    command: "ask-about-audio",
    question: "did I say can or cannot?",
  });
});

// ## Route: a missing sessionId is rejected with 400
void test("Route: a missing sessionId is rejected with 400", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const res = await ctx.request({
    method: "POST",
    url: "/api/chat/audio-review",
    payload: {
      kind: "retranscription",
      sessionId: "",
      messageId: "msg-1",
      newText: "hello",
      diarized: false,
    },
  });
  t.check(res, { statusCode: 400, body: { error: "bad-request", message: "Too small: expected string to have >=1 characters" } });
});

// ## Route: an unknown `kind` is rejected with 400
void test("Route: an unknown `kind` is rejected with 400", async (t) => {
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const ctx = await makeTestServer();
  const res = await ctx.request({
    method: "POST",
    url: "/api/chat/audio-review",
    payload: {
      kind: "something-else",
      sessionId: "sess-1",
      messageId: "msg-1",
    },
  });
  t.check(res, { statusCode: 400, body: { error: "bad-request", message: "Invalid discriminator value. Expected 'retranscription' | 'consulted'" } });
});

// ## `buildRetranscriptionReport`: full payload
void test("`buildRetranscriptionReport`: full payload", async (t) => {
  t.check(
    buildRetranscriptionReport({
      sessionId: "sess-1",
      messageId: "msg-1",
      newText: "the corrected text",
      service: "voxtral",
      diarized: true,
      recordedAt: "2026-06-11T12:00:00Z",
      realtimeTranscript: "the corrected test",
    }),
    {
    kind: "retranscription",
    sessionId: "sess-1",
    messageId: "msg-1",
    newText: "the corrected text",
    diarized: true,
    service: "voxtral",
    recordedAt: "2026-06-11T12:00:00Z",
  },
  );
});

// ## `buildRetranscriptionReport`: unknown service and no recordedAt omit those fields
void test("`buildRetranscriptionReport`: unknown service and no recordedAt omit those fields", async (t) => {
  t.check(
    buildRetranscriptionReport({
      sessionId: "sess-1",
      messageId: "msg-1",
      newText: "text",
      service: undefined,
      diarized: false,
      recordedAt: null,
      realtimeTranscript: null,
    }),
    {
    kind: "retranscription",
    sessionId: "sess-1",
    messageId: "msg-1",
    newText: "text",
    diarized: false,
  },
  );
});

// ## `buildRetranscriptionReport`: null sessionId/messageId skip silently
//
// `--file` runs and old browser tabs that answered without echoing an id both
// land here — no report is attempted.
void test("--file runs and old browser tabs that answered without echoing an id both lan...", async (t) => {
  t.check(buildRetranscriptionReport({ sessionId: null, messageId: "msg-1", newText: "t", service: undefined, diarized: false, recordedAt: null, realtimeTranscript: null }), null);
  t.check(buildRetranscriptionReport({ sessionId: "sess-1", messageId: null, newText: "t", service: undefined, diarized: false, recordedAt: null, realtimeTranscript: null }), null);
});

// ## A garbled result does not replace the person's words in the chat
void test("`buildRetranscriptionReport`: text in another script is not reported", (t) => {
  const report = (newText: string) => buildRetranscriptionReport({
    sessionId: "sess-1", messageId: "msg-1", newText, service: undefined, diarized: false, recordedAt: null,
    realtimeTranscript: "can you add the photosynthesis section",
  });
  t.check(report("ご視聴ありがとうございました"), null);
  t.check(report("can you add a photosynthesis section")?.newText, "can you add a photosynthesis section");
  t.end();
});

// ## `buildConsultedReport`: present ids build the report; absent ones skip
void test("`buildConsultedReport`: present ids build the report; absent ones skip", async (t) => {
  t.check(buildConsultedReport({ sessionId: "sess-1", messageId: "msg-1", question: "was I whispering?" }), {
    kind: "consulted",
    sessionId: "sess-1",
    messageId: "msg-1",
    command: "ask-about-audio",
    question: "was I whispering?",
  });
  t.check(buildConsultedReport({ sessionId: null, messageId: "msg-1", question: "q" }), null);
  t.check(buildConsultedReport({ sessionId: "sess-1", messageId: null, question: "q" }), null);
});

// ## The retranscribe footer names the service and the detected language
//
// The footer names the resolved service, not "(box default)", and the language
// the service detected, so an agent can see that a garbled result decoded the
// audio as another language
// (issues/closed/bugs/2026-11-09-retranscribe-prints-garbled-text-as-success.md).
// A service that reports no language (`""`, voxtral's `"unknown"`) gets no line.
void test("The retranscribe footer names the resolved service and the detected language", (t) => {
  const base = { newText: "hello there", diarized: false, sidecarPath: null, recordedAt: "2026-11-09T10:00:00Z", realtimeTranscript: "hello there" };
  t.check(
    {
      detected: retranscriptionFooter({ ...base, service: "whisper-1", language: "japanese" }),
      none: retranscriptionFooter({ ...base, service: "voxtral", language: "unknown" }),
    },
    {
      detected: ["--", "service: whisper-1", "language: japanese", "recorded-at: 2026-11-09T10:00:00Z", "realtime-transcript: hello there"],
      none: ["--", "service: voxtral", "recorded-at: 2026-11-09T10:00:00Z", "realtime-transcript: hello there"],
    },
  );
  t.end();
});

// The recording in the issue came back as Japanese script and Polish-looking words
// while the realtime transcript was English, and nothing said it was garbled. A
// name in another script, or two transcripts in one script, is no sign of that.
void test("The retranscribe footer warns when the two transcripts are in different scripts", (t) => {
  const warned = (newText: string, realtimeTranscript: string | null) =>
    retranscriptionFooter({ newText, realtimeTranscript, service: "s", language: "", diarized: false, sidecarPath: null, recordedAt: null })
      .some((line) => line.startsWith("warning: "));
  t.check([
    warned("ご視聴ありがとうございました dziękuję", "can you add the photosynthesis section"),
    warned("Can you call 太郎 about the photosynthesis section", "can you call taro about the photosynthesis section"),
    warned("Dziękuję bardzo", "thank you very much"),
    warned("ご視聴ありがとうございました", "ご視聴ありがとう"),
    warned("ご視聴ありがとうございました", null),
    warned("ご視聴ありがとうございました", "добавь раздел про фотосинтез"),
    warned("東京駅前集合", "とうきょうえきまえ しゅうごう"),
    warned("Speaker 1A: はい\nSpeaker 2A: いいえ\nunknown: うん", "はい いいえ"),
  ], [true, false, false, false, false, true, false, false]);
  t.end();
});
