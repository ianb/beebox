// The logins a sandboxed run is given. A refresh rotates the token and signs
// out every other copy, so a run must hold no refresh token.

import { test } from "tap";
import { claudeRunLogin, codexRunLogin } from "../../../../../src/dev/replay-bench/recorded/sandbox/run-home.js";

const now = Date.parse("2026-11-03T12:00:00Z");
const HOUR = 60 * 60_000;

void test("a Claude login loses its refresh token and must outlast the run", (t) => {
  const stored = (expiresAt: number): string => JSON.stringify({ claudeAiOauth: { accessToken: "short", refreshToken: "long", expiresAt, scopes: ["user:inference"] } });
  t.check(JSON.parse(claudeRunLogin(stored(now + HOUR), { now })), { claudeAiOauth: { accessToken: "short", expiresAt: now + HOUR, scopes: ["user:inference"] } });
  t.checkThrows(() => claudeRunLogin(stored(now + HOUR / 4), { now }), "LoginEndsSoonError: The Claude login ends in 15 minutes, too soon for a run. Use Claude once on this machine to renew it.");
  t.end();
});

void test("a Codex login keeps the field, which Codex requires, and not the token", (t) => {
  const stored = JSON.stringify({ last_refresh: "2026-11-03", tokens: { access_token: "short", refresh_token: "long", account_id: "a1" } });
  t.check(JSON.parse(codexRunLogin(stored)), { last_refresh: "2026-11-03", tokens: { access_token: "short", refresh_token: "", account_id: "a1" } });
  t.end();
});
