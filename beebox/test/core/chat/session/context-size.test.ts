// # How much of a chat the model holds
//
// `contextAfter` (`src/core/chat/session/context-size.ts`) reads it from the
// raw messages: the last call's whole prompt. The usage values are those of one
// real Opus call on 2026-12-25; the compaction is a real one on Haiku.
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import type { ChatBackendMessage } from "../../../../src/services/claude-chat-types.js";
import { contextAfter } from "../../../../src/core/chat/session/context-size.js";

function message(fields: Record<string, unknown>): ChatBackendMessage {
  // eslint-disable-next-line no-restricted-syntax -- test-only: the fields the reader takes, of the SDK's large union
  return fields as unknown as ChatBackendMessage;
}

function call(fields: Record<string, unknown>, cacheCreation?: Record<string, number>): ChatBackendMessage {
  return message({
    type: "assistant", parent_tool_use_id: null, ...fields,
    message: { model: "claude-opus-5-6", content: [], usage: {
      input_tokens: 4, output_tokens: 69, cache_read_input_tokens: 71_182, cache_creation_input_tokens: 132,
      cache_creation: cacheCreation ?? { ephemeral_1h_input_tokens: 132, ephemeral_5m_input_tokens: 0 },
    } },
  });
}

void test("the context is the main agent's last prompt, cached parts included", (t) => {
  t.check(contextAfter(call({})), { contextTokens: 71_318, shortCache: false });
  t.check(contextAfter(call({}, { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 132 })), { contextTokens: 71_318, shortCache: true });
  // A subagent has a context of its own.
  t.check(contextAfter(call({ parent_tool_use_id: "toolu_1" })), null);
  t.end();
});

void test("a compaction leaves what it kept", (t) => {
  t.check(
    contextAfter(message({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 142_666, post_tokens: 5034 } })),
    { contextTokens: 5034, shortCache: false },
  );
  t.end();
});

void test("another engine's messages do not say", (t) => {
  t.check(contextAfter({ provider: "codex", message: { type: "assistant", session_id: "s", message: { role: "assistant", content: [] } } }), null);
  t.end();
});
