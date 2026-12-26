// Token counts come from Claude Code's transcript, which repeats a call's usage
// on every content block (plan:fast-cheap-box, "Measured on 2026-12-25").

import { test } from "tap";
import { addUp, callsInTranscript, pricedAt } from "../../../../src/dev/replay-bench/one-run/model-calls.js";

function line(id: string, { output, model }: { output: number; model: string }): string {
  return JSON.stringify({
    type: "assistant",
    timestamp: "2026-12-25T10:00:00.000Z",
    message: {
      id, model,
      usage: {
        input_tokens: 10, output_tokens: output, cache_read_input_tokens: 1000, cache_creation_input_tokens: 300,
        cache_creation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 200 },
      },
    },
  });
}

void test("one call written on two lines counts once, with its last usage", async (t) => {
  const text = [
    line("msg_1", { output: 3, model: "claude-opus-5-6" }),
    line("msg_1", { output: 50, model: "claude-opus-5-6" }),
    JSON.stringify({ type: "user", message: { role: "user", content: "hi" } }),
    line("msg_2", { output: 7, model: "<synthetic>" }),
    "",
  ].join("\n");
  t.check(callsInTranscript(text), [
    { at: Date.parse("2026-12-25T10:00:00.000Z"), model: "claude-opus-5-6", tokens: { input: 10, output: 50, cacheWrite5m: 100, cacheWrite1h: 200, cacheRead: 1000 } },
  ]);
});

void test("one call with no listed price leaves the whole run unpriced", async (t) => {
  const calls = callsInTranscript([line("a", { output: 1, model: "claude-opus-5-6" }), line("b", { output: 1, model: "some-other-model" })].join("\n"));
  // A total that left the unknown call out would read as a cheap run.
  t.check(addUp(calls), { tokens: { input: 20, output: 2, cacheWrite5m: 200, cacheWrite1h: 400, cacheRead: 2000 }, costUsd: null });
});

void test("an OpenRouter run is priced by its own model's list price", async (t) => {
  const calls = callsInTranscript(line("a", { output: 1000, model: "a-name-the-provider-chose" }));
  // 310 tokens in at $1, 1,000 out at $2, 1,000 read from the cache at $0.10.
  t.check(addUp(pricedAt({ input: 1, output: 2, cacheRead: 0.1 }, calls)).costUsd, 0.00241);
});
