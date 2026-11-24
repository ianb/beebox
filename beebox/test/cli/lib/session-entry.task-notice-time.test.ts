// # A late task notice carries the time it was first queued
//
// The Claude CLI queues a `<task-notification>` when a background task ends,
// but writes it into the transcript only with the next turn. A process stopped
// with a shell running queues "was stopped" at teardown; the next process, on
// resume, delivers its own "didn't finish before the previous session ended"
// notice for the same task. The lines below mirror that shape, reproduced with
// CLI 0.3.330: the delivered entry gets the earliest enqueue time for its task.

import { writeFile } from "node:fs/promises";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { parseSessionLog } from "../../../src/cli/lib/session.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

const notice = (status: string, summary: string) =>
  `<task-notification>\n<task-id>b1</task-id>\n<status>${status}</status>\n<summary>${summary}</summary>\n</task-notification>`;

const lines = [
  { type: "user", uuid: "u1", timestamp: "2026-11-24T12:25:11.000Z", message: { role: "user", content: "Start the build in the background." } },
  { type: "assistant", uuid: "a1", timestamp: "2026-11-24T12:25:14.000Z", message: { role: "assistant", model: "claude-haiku", content: [{ type: "text", text: "started" }] } },
  // Teardown: the first process queues its notice and exits before a turn delivers it.
  { type: "queue-operation", operation: "enqueue", timestamp: "2026-11-24T12:27:10.000Z", content: notice("killed", "Background command was stopped") },
  // Resume, later: the next process queues and delivers its own notice for b1.
  { type: "queue-operation", operation: "enqueue", timestamp: "2026-11-24T15:02:00.000Z", content: notice("stopped", "Background shell command didn't finish before the previous session ended") },
  { type: "queue-operation", operation: "dequeue", timestamp: "2026-11-24T15:02:00.050Z" },
  { type: "user", uuid: "u2", timestamp: "2026-11-24T15:02:00.100Z", message: { role: "user", content: notice("stopped", "Background shell command didn't finish before the previous session ended") } },
  { type: "user", uuid: "u3", timestamp: "2026-11-24T15:02:00.200Z", message: { role: "user", content: "How did it go?" } },
];

void test("A delivered task notice carries the earliest enqueue time for its task; other entries carry none", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const logPath = box.path("late-notice.jsonl");
  await writeFile(logPath, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const { entries } = await parseSessionLog({ logPath, slice: { mode: "tail", tail: 10 } });
  t.check(entries.map((e) => ({ uuid: e.uuid, queuedAt: e.taskNoticeQueuedAt ?? null })), [
    { uuid: "u1", queuedAt: null },
    { uuid: "a1", queuedAt: null },
    { uuid: "u2", queuedAt: "2026-11-24T12:27:10.000Z" },
    { uuid: "u3", queuedAt: null },
  ]);
});
