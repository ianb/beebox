// # Recorded app-server frames through the chat parsers
//
// Frames recorded from codex-cli 0.171.0 (`fixtures/probe-*.jsonl`, sanitized
// from the plan's probe logs: only frames the chat backend reads, with every
// string outside the structural fields replaced by "synthetic") go through
// the production parsers and the sub-agent tracker (plan:codex-chat-app-server,
// Track 1). A parser that grew stricter or looser than the pinned protocol
// fails here. Each frame prints one line: what it was, then what the tracker
// made of it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readFileSync } from "node:fs";
import { parseChatNotification, subAgentNotification, threadIdOf, turnIdOf } from "../../../../src/services/codex-app-server/chat/protocol.js";
import { trackSubAgents, type SubAgentTracker } from "../../../../src/services/codex-app-server/chat/sub-agents.js";
import { isRecord } from "../../../../src/shared/is-record.js";

/** The last six characters of an id: enough to tell threads apart in a line. */
const short = (id: string): string => id.slice(-6);

function replay(name: string): string[] {
  const lines: string[] = [];
  let tracker: SubAgentTracker | null = null;
  for (const text of readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8").split("\n")) {
    if (text === "") continue;
    const frame: unknown = JSON.parse(text);
    if (!isRecord(frame)) throw new TypeError(`fixture line is not an object: ${text}`);
    const { method, params, result } = frame;
    if (typeof method !== "string") {
      if (isRecord(result) && "thread" in result) {
        const threadId = threadIdOf("thread/start", result);
        tracker = trackSubAgents({ parentThreadId: threadId, now: () => 0, newId: () => "id" });
        lines.push(`thread ${short(threadId)}`);
      } else {
        lines.push(`turn ${short(turnIdOf(result))}`);
      }
      continue;
    }
    const notification = parseChatNotification(method, params);
    if (notification === null) throw new TypeError(`fixture holds an unconsumed method: ${method}`);
    let line = `${method} ${short(notification.params.threadId)}`;
    if (notification.method === "item/completed") line += ` ${notification.params.item.kind}`;
    if (notification.method === "turn/completed" || notification.method === "turn/started") line += ` ${notification.params.turn.status}`;
    const forTracker = subAgentNotification(notification);
    if (tracker !== null && forTracker !== null) {
      const step = tracker.handle(forTracker);
      for (const message of step.messages) line += message.type === "task" ? ` → task ${message.task.phase}` : ` → level ${String(message.tasks.length)}`;
      if (step.nativeEnd !== null) line += ` → end ${step.nativeEnd.status}${step.nativeEnd.direct ? " direct" : ""}`;
    }
    lines.push(line);
  }
  return lines;
}

void test("A spawn: the child outlives the parent's two turns and ends once", async (t) => {
  t.check(replay("probe-spawn.jsonl"), [
    "thread 8d07e7",
    "turn 756e41",
    "thread/status/changed 8d07e7",
    "turn/started 8d07e7 inProgress",
    "item/completed 8d07e7 other",
    "item/completed 8d07e7 other",
    "thread/tokenUsage/updated 8d07e7",
    "item/completed 8d07e7 other",
    "item/completed 8d07e7 spawn → task started → level 1",
    "thread/status/changed 620cc9",
    "thread/tokenUsage/updated 8d07e7",
    "thread/status/changed 620cc9",
    "turn/started 620cc9 inProgress",
    "item/completed 8d07e7 agentMessage",
    "thread/tokenUsage/updated 8d07e7",
    "thread/status/changed 8d07e7",
    "turn/completed 8d07e7 completed",
    "item/completed 620cc9 other → task progress",
    "item/completed 620cc9 other",
    "item/completed 620cc9 agentMessage",
    "turn d2add3",
    "thread/status/changed 8d07e7",
    "turn/started 8d07e7 inProgress",
    "item/completed 8d07e7 other",
    "item/completed 8d07e7 agentMessage",
    "thread/tokenUsage/updated 8d07e7",
    "thread/status/changed 8d07e7",
    "turn/completed 8d07e7 completed",
    "thread/tokenUsage/updated 620cc9",
    "item/completed 620cc9 other",
    "item/completed 620cc9 other",
    "thread/tokenUsage/updated 620cc9",
    "item/completed 620cc9 agentMessage",
    "thread/tokenUsage/updated 620cc9",
    "thread/status/changed 620cc9",
    "turn/completed 620cc9 completed → end completed direct",
  ]);
});

void test("A resume: the thread id, then one turn", async (t) => {
  t.check(replay("probe-resume.jsonl"), [
    "thread/status/changed 263104",
    "thread 263104",
    "thread/tokenUsage/updated 263104",
    "turn 2511a1",
    "thread/status/changed 263104",
    "turn/started 263104 inProgress",
    "item/completed 263104 other",
    "item/completed 263104 agentMessage",
    "thread/tokenUsage/updated 263104",
    "thread/status/changed 263104",
    "turn/completed 263104 completed",
  ]);
});

void test("A run killed mid-child", async (t) => {
  t.check(replay("probe-kill.jsonl"), [
    "thread 8bf09c",
    "turn ffff92",
    "thread/status/changed 8bf09c",
    "turn/started 8bf09c inProgress",
    "item/completed 8bf09c other",
    "item/completed 8bf09c other",
    "thread/tokenUsage/updated 8bf09c",
    "item/completed 8bf09c other",
    "item/completed 8bf09c spawn → task started → level 1",
    "thread/status/changed d03c4a",
    "thread/tokenUsage/updated 8bf09c",
    "thread/status/changed d03c4a",
    "turn/started d03c4a inProgress",
    "item/completed 8bf09c agentMessage",
    "thread/tokenUsage/updated 8bf09c",
    "thread/status/changed 8bf09c",
    "turn/completed 8bf09c completed",
    "item/completed d03c4a other → task progress",
    "item/completed d03c4a other",
  ]);
});

// The lifecycle discriminants the backend consumes are checked exhaustively:
// a status type the pinned protocol does not have is a protocol change, which
// the backend treats as loss, not a frame to skip.
void test("An unknown thread status type does not parse", async (t) => {
  await t.checkThrows(
    () => parseChatNotification("thread/status/changed", { threadId: "t", status: { type: "unexpected" } }),
    "AppServerFrameError",
  );
});
