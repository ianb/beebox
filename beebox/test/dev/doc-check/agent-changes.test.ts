// # The limits on the box agent's changelog
//
// A curator lands entries unread, so the check is what keeps the doc short.

import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { sectionHandles } from "../../../src/core/agent-guide/sections.js";
import { agentChangesProblems } from "../../../src/dev/doc-check/agent-changes.js";
import { PACKAGE_ROOT } from "../../../src/lib/package-root.js";

const handles = new Set(["TOOLS"]);
const check = (...lines: string[]) => agentChangesProblems({ text: lines.join("\n"), handles });
const entry = (date: string, text?: string) => `- ${date} (abc1234): ${text ?? "A thing changed."}`;

void test("Well-formed entries pass; text that is not an entry is ignored", async (t) => {
  t.check(check("# Title", "", "Prose.", entry("2026-10-29", "See **TOOLS**."), entry("2026-10-20")), []);
});

void test("A line that is not an entry is named", async (t) => {
  t.check(check("- 2026-10-29: no hash"), ['line 1 is not "- YYYY-MM-DD (hash): text"']);
  t.check(check("- 2026-02-30 (abc1234): not a real day"), ['line 1 is not "- YYYY-MM-DD (hash): text"']);
  t.check(check("-2026-10-29 (abc1234): no space"), ['line 1 is not "- YYYY-MM-DD (hash): text"']);
});

void test("Thirty words pass and thirty-one fail", async (t) => {
  t.check(check(entry("2026-10-29", Array.from({ length: 30 }, () => "w").join(" "))), []);
  t.check(check(entry("2026-10-29", Array.from({ length: 31 }, () => "w").join(" "))), ["line 1 has 31 words; the limit is 30"]);
});

void test("Entries are newest first", async (t) => {
  t.check(check(entry("2026-10-20"), entry("2026-10-29")), ["line 2 is out of order; entries are newest first"]);
});

void test("A guide section that does not exist is named", async (t) => {
  t.check(check(entry("2026-10-29", "See **GONE**.")), ["line 1 names **GONE**, which is not a guide section"]);
});

// The span includes both ends: the thirteenth entry fails at exactly ten days,
// and passes at eleven. The cap was 10 until 2026-11-14 (boxholder: raised to
// 12 when a busy fortnight filled it).
void test("At most twelve entries in ten days", async (t) => {
  const twelve = [30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 21, 21].map((day) => entry(`2026-10-${String(day)}`));
  t.check(check(...twelve, entry("2026-10-19")), []);
  t.check(check(...twelve, entry("2026-10-20")), ["13 entries in the 10 days up to 2026-10-30; the limit is 12"]);
});

// The window is measured back from the newest entry, both ends included. It
// replaced a cap of forty entries on 2026-12-26 (boxholder: after 30 days
// "the agents have lived in the new world for a while").
void test("No entry is more than thirty days older than the newest", async (t) => {
  t.check(check(entry("2026-12-26"), entry("2026-11-26")), []);
  t.check(check(entry("2026-12-26"), entry("2026-11-25")), [
    "line 2 is more than 30 days older than the newest entry (2026-12-26); run schedules/agent-changes/tidy",
  ]);
});

void test("The shipped doc is within the limits", async (t) => {
  const text = fs.readFileSync(path.join(PACKAGE_ROOT, "docs", "box", "agent-changes.md"), "utf8");
  t.check(agentChangesProblems({ text, handles: new Set(sectionHandles()) }), []);
});
