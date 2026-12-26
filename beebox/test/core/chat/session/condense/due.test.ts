// # When a quiet chat is due to be condensed
//
// Track 3 of plan:fast-cheap-box. The cache lives 60 minutes from the last
// model call. Condensing after 50 minutes catches it warm; 55 leaves time for
// the call to start. Below 100,000 tokens it saves too little.
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { condenseDue, type QuietChat } from "../../../../../src/core/chat/session/condense/due.js";

const MINUTE = 60_000;

function verdict(chat: Partial<QuietChat>, at?: { minutes?: number; inUse?: boolean }) {
  const { minutes = 50, inUse = false } = at ?? {};
  return condenseDue(
    { lastCallAt: 0, contextTokens: 100_000, shortCache: false, model: "claude-opus-5-6", ...chat },
    { now: minutes * MINUTE, inUse },
  );
}

void test("a large chat is due from 50 to 55 minutes after its last model call", (t) => {
  t.check(verdict({}, { minutes: 49.9 }), { due: false, reason: "recent" });
  t.check(verdict({}, { minutes: 50 }), { due: true });
  t.check(verdict({}, { minutes: 55 }), { due: true });
  // The machine slept, or the chat was in use until now: the cache is gone.
  t.check(verdict({}, { minutes: 55.1 }), { due: false, reason: "cache-expired" });
  t.end();
});

void test("a chat that would not gain is not due", (t) => {
  t.check(verdict({ contextTokens: 99_999 }), { due: false, reason: "small" });
  // A five-minute cache was cold long ago.
  t.check(verdict({ shortCache: true }), { due: false, reason: "short-cache" });
  // A model with a provider prefix is an owner-added OpenRouter model.
  t.check(verdict({ model: "deepseek/deepseek-v4" }), { due: false, reason: "other-provider" });
  t.check(verdict({}, { inUse: true }), { due: false, reason: "in-use" });
  t.end();
});
