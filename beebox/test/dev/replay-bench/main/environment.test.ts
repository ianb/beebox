// A benched agent runs with every permission, so what it inherits is an allow
// list (plan:fast-cheap-box, Track 2, Isolation).

import { test } from "tap";
import { benchEnvironment } from "../../../../src/dev/replay-bench/main/environment.js";

void test("only the named variables pass, and the stores are thrown away", async (t) => {
  const source = {
    PATH: "/bin", HOME: "/home/user",
    ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "b", CLAUDE_CODE_OAUTH_TOKEN: "c", BBX_AGENT_TOKEN: "d",
    // A value for a store of this machine loses to the throwaway one.
    BBX_SECRETS_FILE: "/home/user/.config/beebox/secrets.json",
    BBX_TIME: "2020-01-01T00:00:00Z",
  };
  t.check(benchEnvironment(source, { stateDir: "/work", boxTime: "2026-11-17T08:00:00-06:00", clockDir: "/work/clock" }), {
    PATH: "/work/clock:/bin",
    HOME: "/home/user",
    BBX_SECRETS_FILE: "/work/secrets.json",
    BBX_AUTH_FILE: "/work/auth.json",
    BBX_GOOGLE_TOKENS_FILE: "/work/google-tokens.json",
    BBX_PUSH_STORE_DIR: "/work/push",
    BBX_NOTIFY_FAKE: "1",
    BBX_NO_URLCHECK: "1",
    BBX_TIME: "2026-11-17T08:00:00-06:00",
  });
});
