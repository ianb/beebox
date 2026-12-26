// The exclusion rule that keeps the sealed test set out of the replay data.
// Entries dated 2026-11-25 or later are sealed, and one such entry seals its
// whole session (plan:fast-cheap-box, held-out sets).

import { test } from "tap";
import { SEALED_FROM, SessionDates, refuseSessionsNamingSealed, type JudgedSession, type SessionVerdict } from "../../../../../src/dev/replay-bench/recorded/fetch/eligibility.js";

function verdictOf(...entries: unknown[]): SessionVerdict {
  const dates = new SessionDates(SEALED_FROM);
  for (const entry of entries) dates.observe(typeof entry === "string" ? entry : JSON.stringify(entry));
  return dates.verdict();
}

const before = { type: "user", timestamp: "2026-11-24T23:59:59.999Z" };

void test("one entry at the cutoff excludes the whole session", (t) => {
  t.check(verdictOf(before), "eligible");
  t.check(verdictOf(before, { type: "assistant", timestamp: "2026-11-25T00:00:00.000Z" }, before), "dated-after-cutoff");
  // The same moment written with another zone's offset: 19:00 in New York is midnight UTC.
  t.check(verdictOf(before, { type: "assistant", timestamp: "2026-11-24T19:00:00-05:00" }), "dated-after-cutoff");
  // A line type with no date of its own can carry a dated entry inside it.
  t.check(verdictOf(before, { type: "file-history-snapshot", snapshot: { timestamp: "2026-11-26T08:00:00.000Z" } }), "dated-after-cutoff");
  t.end();
});

void test("a date the person wrote about is not an entry's date", (t) => {
  const quoted = { ...before, message: { content: 'the log says {"timestamp":"2026-12-01T00:00:00Z"}' } };
  t.check(verdictOf(quoted), "eligible");
  t.end();
});

void test("a session whose dates cannot be read is excluded", (t) => {
  t.check(verdictOf(before, '{"type":"user","timest'), "unreadable");
  t.check(verdictOf(before, { timestamp: "soon" }), "unreadable");
  t.check(verdictOf({ type: "mode", mode: "default" }), "no-dates");
  t.end();
});

// A title or review pass runs beside a chat. It can end before the cutoff and
// still quote a chat that later passed it.
void test("an early session that names a sealed one is excluded", (t) => {
  const session = ([sessionId, verdict, text]: [string, SessionVerdict, string]): JudgedSession => ({ sessionId, verdict, holds: (wanted) => text.includes(wanted) });
  const verdicts = refuseSessionsNamingSealed([
    session(["sealed-chat", "dated-after-cutoff", ""]),
    session(["title-pass", "eligible", "Name the chat sealed-chat"]),
    session(["other-chat", "eligible", "What is on the list this week?"]),
  ]);
  t.check([...verdicts], [["sealed-chat", "dated-after-cutoff"], ["title-pass", "names-a-sealed-session"], ["other-chat", "eligible"]]);
  t.end();
});
