// # Codex chat over app-server: sub-agents as background tasks
//
// A spawned child thread is a background task of the chat
// (plan:codex-chat-app-server, Tracks 2 and 3). The backend publishes the
// tracker's task messages, keeps a child live while its turn's file changes
// are validated, puts validator feedback into the next parent input, and only
// then publishes the one settle. Children's own items are not shown in the
// parent chat.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { consoleLines } from "../../../helpers/console-lines.js";
import { PARENT, startChat, type ChatHarness } from "./harness.js";
import { agentMessage, commandItem, fileChangeItem, spawnItem, subAgentActivityItem, tokenUsage, turnCompleted, turnStarted } from "./frames.js";
import { eventually } from "@ianbicking/tap-check/check";
import { stripChatAppTags } from "../../../../src/shared/chat-tags.js";
import { readCodexTurnUsage } from "../../../../src/core/codex-usage.js";

const CHILD = "thr-child";

/** A parent turn that spawns CHILD and ends; the child's first turn is running. */
async function spawnChild(chat: ChatHarness): Promise<void> {
  chat.send("build the reading log");
  await chat.connection.requested("turn/start");
  chat.emit(
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    spawnItem(PARENT, { turnId: "turn-1", id: "spawn-1", receivers: [CHILD], prompt: "Build the reading-log view\nDetails follow." }),
    turnStarted(CHILD, { id: "child-1", rootTurnId: "turn-1" }),
    agentMessage(PARENT, { turnId: "turn-1", id: "m-1", text: "Building it in the background." }),
    turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(7);
}

const SPAWNED = [
  "init thr-parent",
  "user build the reading log",
  'assistant tool Agent {"action":"spawnAgent","status":"completed","thread_ids":["thr-child"],"prompt":"Build the reading-log view\\nDetails follow.","agents":{"thr-child":{"status":"pendingInit","message":null}}}',
  'task started thr-child running "Build the reading-log view"',
  "level [thr-child]",
  "assistant Building it in the background.",
  "result completed error=false",
];

// The child outlives the parent's turn, its own items stay out of the chat,
// and its end publishes one settle and an empty level.
void test("A child outlives the parent's turn and settles once when its turn ends", async (t) => {
  consoleLines(t, "warn");
  const chat = await startChat(t, {});
  await spawnChild(chat);
  chat.emit(
    agentMessage(CHILD, { turnId: "child-1", id: "cm-1", text: "child talking to itself" }),
    turnCompleted(CHILD, { id: "child-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(10);
  t.check(chat.lines, [
    ...SPAWNED,
    'task progress thr-child "Build the reading-log view"',
    'task settled thr-child completed "Build the reading-log view" wake',
    "level []",
  ]);
});

/** The text the parent's `n`th turn sent, and what a reloaded transcript shows of it (text parts joined, `<chat-app>` removed). */
function parentInput(chat: ChatHarness, n: number): { input: unknown; reloaded: string } {
  const input = chat.connection.requests.filter((r) => r.operation === "turn/start")[n]?.params["input"];
  const texts = Array.isArray(input) ? input.map((part: { text?: string }) => part.text ?? "") : [];
  return { input, reloaded: stripChatAppTags(texts.join("\n")) };
}

const LOOSE = "Trick scripts must be in a subdirectory: tricks/scripts/&lt;name&gt;/index.ts, not directly in tricks/scripts/";

// Validation errors make the settle `failed` even though Codex said
// `completed`. The next parent input carries the child's last message and the
// validator's reason in a hidden `<chat-app>` note, so the parent reads why
// and a reloaded transcript shows only the person's words.
void test("A child edit that fails validation settles failed; its result and the reason reach the next parent input, hidden", async (t) => {
  consoleLines(t, "warn");
  const chat = await startChat(t, {});
  // A trick script outside its subdirectory always fails validation.
  await chat.box.write("tricks/scripts/loose.ts", "export {};\n");
  await spawnChild(chat);
  chat.emit(
    fileChangeItem(CHILD, { turnId: "child-1", id: "fc-1", paths: [chat.box.path("tricks/scripts/loose.ts")] }),
    agentMessage(CHILD, { turnId: "child-1", id: "cm-1", text: "Done: <view> added" }),
    turnCompleted(CHILD, { id: "child-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(10);
  t.check(chat.lines.slice(SPAWNED.length), [
    'task progress thr-child "Build the reading-log view"',
    'task settled thr-child failed "Build the reading-log view" (Bee Box validation failed) wake',
    "level []",
  ]);
  chat.send("how did it go?");
  await chat.connection.requested("turn/start", 2);
  t.check(parentInput(chat, 1), {
    input: [
      {
        type: "text",
        text: `<chat-app>\n<subagent-result thread="thr-child" status="failed">\nSub-agent thr-child ended (failed).\nIts last message:\nDone: &lt;view&gt; added\n\nBee Box validation failed for files it changed:\n${LOOSE}\n</subagent-result>\n</chat-app>`,
        text_elements: [],
      },
      { type: "text", text: "how did it go?", text_elements: [] },
    ],
    reloaded: "how did it go?",
  });
});

// A rename reaches the validator at its destination (`kind.move_path`); the
// old path no longer exists and would validate clean.
void test("A file a child moves is validated where it now is", async (t) => {
  consoleLines(t, "warn");
  const chat = await startChat(t, {});
  await chat.box.write("tricks/scripts/loose.ts", "export {};\n");
  await spawnChild(chat);
  chat.emit(
    fileChangeItem(CHILD, { turnId: "child-1", id: "fc-1", paths: [chat.box.path("tricks/scripts/old/index.ts")], moveTo: chat.box.path("tricks/scripts/loose.ts") }),
    turnCompleted(CHILD, { id: "child-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(10);
  t.check(chat.lines.at(-2), 'task settled thr-child failed "Build the reading-log view" (Bee Box validation failed) wake');
});

// A turn superseded by the child's next turn is not settled, so its failed
// validation does not reach the parent either; the newer turn's own result does.
void test("A superseded child turn's failed validation leaves no note", async (t) => {
  consoleLines(t, "warn");
  const chat = await startChat(t, {});
  await chat.box.write("tricks/scripts/loose.ts", "export {};\n");
  await spawnChild(chat);
  chat.emit(
    fileChangeItem(CHILD, { turnId: "child-1", id: "fc-1", paths: [chat.box.path("tricks/scripts/loose.ts")] }),
    turnCompleted(CHILD, { id: "child-1", rootTurnId: "turn-1", status: "completed" }),
    turnStarted(CHILD, { id: "child-2", rootTurnId: "turn-1" }),
    turnCompleted(CHILD, { id: "child-2", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(10);
  chat.send("and?");
  await chat.connection.requested("turn/start", 2);
  t.check({ lines: chat.lines.slice(SPAWNED.length), next: parentInput(chat, 1) }, {
    lines: ['task progress thr-child "Build the reading-log view"', 'task settled thr-child completed "Build the reading-log view" wake', "level []", "user and?"],
    // Only the newer turn's own result: completed, and no validation reason from the superseded one.
    next: {
      input: [
        { type: "text", text: '<chat-app>\n<subagent-result thread="thr-child" status="completed">\nSub-agent thr-child ended (completed).\nIt sent no message.\n</subagent-result>\n</chat-app>', text_elements: [] },
        { type: "text", text: "and?", text_elements: [] },
      ],
      reloaded: "and?",
    },
  });
});

// Multi-agent v2 models report a spawn as a `subAgentActivity` item (the
// prompt is encrypted), as in a real acceptance run's parent rollout. The
// child is the parent's own, labelled from its agent path (here its turn
// started first, so the level relabels it), and its completion activity
// between turns is no step of any turn.
void test("A v2 spawn registers a direct child named from its path, and its completion between turns is quiet", async (t) => {
  const warnings = consoleLines(t, "warn");
  const chat = await startChat(t, {});
  chat.send("start a timer");
  await chat.connection.requested("turn/start");
  chat.emit(
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    turnStarted(CHILD, { id: "child-1", rootTurnId: "turn-1" }),
    subAgentActivityItem(PARENT, { turnId: "turn-1", id: "call-1", kind: "started", agentThreadId: CHILD, agentPath: "/root/subagent_wait" }),
    turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(7);
  chat.emit(
    agentMessage(CHILD, { turnId: "child-1", id: "cm-1", text: "Timer done." }),
    turnCompleted(CHILD, { id: "child-1", rootTurnId: "turn-1", status: "completed" }),
    subAgentActivityItem(PARENT, { turnId: "turn-1", id: "subagent-completed-1", kind: "completed", agentThreadId: CHILD, agentPath: "/root/subagent_wait" }),
  );
  await chat.waitForLines(10);
  chat.send("done?");
  await chat.connection.requested("turn/start", 2);
  t.check({ lines: chat.lines, next: parentInput(chat, 1).input, warnings: warnings() }, {
    lines: [
      "init thr-parent",
      "user start a timer",
      'task started thr-child running "Codex sub-agent"',
      "level [thr-child]",
      'assistant tool Agent {"description":"/root/subagent_wait","kind":"started","thread_id":"thr-child"}',
      "level [thr-child]",
      "result completed error=false",
      'task progress thr-child "subagent wait"',
      'task settled thr-child completed "subagent wait" wake',
      "level []",
      "user done?",
    ],
    next: [
      { type: "text", text: '<chat-app>\n<subagent-result thread="thr-child" status="completed">\nSub-agent thr-child ended (completed).\nIts last message:\nTimer done.\n</subagent-result>\n</chat-app>', text_elements: [] },
      { type: "text", text: "done?", text_elements: [] },
    ],
    // No usage frames were sent, so no ledger warning either; the completion item drew none.
    warnings: [],
  });
});

// Two turns of one child ending close together: each row is that turn's
// delta from the total taken at its own end, written one after the other.
void test("Two quick turns of one child record their own deltas", async (t) => {
  consoleLines(t, "warn");
  const chat = await startChat(t, {});
  await spawnChild(chat);
  chat.emit(
    tokenUsage(CHILD, { turnId: "child-1", input: 100, output: 1 }),
    turnCompleted(CHILD, { id: "child-1", rootTurnId: "turn-1", status: "completed" }),
    turnStarted(CHILD, { id: "child-2", rootTurnId: "turn-1" }),
    tokenUsage(CHILD, { turnId: "child-2", input: 140, output: 2 }),
    turnCompleted(CHILD, { id: "child-2", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(9);
  await eventually(async () => (await readCodexTurnUsage(chat.box.root)).filter((row) => row.sessionId === CHILD).length === 2, { label: "two child rows" });
  t.check((await readCodexTurnUsage(chat.box.root)).filter((row) => row.sessionId === CHILD).map((row) => row.usage.inputTokens), [100, 40]);
});

// The child's next turn starts while its previous turn is still being
// validated: that settle is dropped and the child stays live for the new turn.
void test("A child that starts a new turn during validation stays live", async (t) => {
  consoleLines(t, "warn");
  const chat = await startChat(t, {});
  await spawnChild(chat);
  chat.emit(
    turnCompleted(CHILD, { id: "child-1", rootTurnId: "turn-1", status: "completed" }),
    turnStarted(CHILD, { id: "child-2", rootTurnId: "turn-1" }),
  );
  chat.emit(turnCompleted(CHILD, { id: "child-2", rootTurnId: "turn-1", status: "failed" }));
  await chat.waitForLines(9);
  t.check(chat.lines.slice(SPAWNED.length), [
    'task settled thr-child failed "Build the reading-log view" wake',
    "level []",
  ]);
});

// A grandchild's turn/started can arrive before any spawn names it. It holds
// the run as a live descendant; it is never shown as the parent's child.
void test("A descendant seen before its spawn item holds the run", async (t) => {
  const chat = await startChat(t, {});
  await spawnChild(chat);
  chat.emit(turnStarted("thr-grandchild", { id: "g-1", rootTurnId: "turn-1" }));
  await chat.waitForLines(9);
  t.check(chat.lines.slice(SPAWNED.length), [
    'task started thr-grandchild running "Codex sub-agent"',
    "level [thr-child, thr-grandchild]",
  ]);
  // Its result belongs to its own parent, so its settle asks for no wake.
  chat.emit(turnCompleted("thr-grandchild", { id: "g-1", rootTurnId: "turn-1", status: "completed" }));
  await chat.waitForLines(11);
  t.check(chat.lines.slice(SPAWNED.length + 2), [
    'task settled thr-grandchild completed "Codex sub-agent"',
    "level [thr-child]",
  ]);
});

// Stop with a live child keeps the process, so the stopped turn's command
// can finish while a newer turn runs. Its item belongs to the stopped turn:
// it is not shown as a step of the running one, and draws no warning.
void test("A stopped turn's late command is not shown in the turn running now", async (t) => {
  const warnings = consoleLines(t, "warn");
  consoleLines(t, "info");
  const chat = await startChat(t, {});
  await spawnChild(chat);
  chat.send("sleep 30");
  await chat.connection.requested("turn/start", 2);
  chat.emit(turnStarted(PARENT, { id: "turn-2", rootTurnId: "turn-2" }));
  await chat.run.interrupt();
  await chat.connection.requested("turn/interrupt");
  chat.emit(turnCompleted(PARENT, { id: "turn-2", rootTurnId: "turn-2", status: "interrupted" }));
  await chat.waitForLines(SPAWNED.length + 2);
  chat.send("next");
  await chat.connection.requested("turn/start", 3);
  chat.emit(
    turnStarted(PARENT, { id: "turn-3", rootTurnId: "turn-3" }),
    commandItem(PARENT, { turnId: "turn-2", id: "cmd-late", command: "sleep 30" }),
    agentMessage(PARENT, { turnId: "turn-3", id: "m-3", text: "Here." }),
    turnCompleted(PARENT, { id: "turn-3", rootTurnId: "turn-3", status: "completed" }),
  );
  await chat.waitForLines(SPAWNED.length + 5);
  t.check({ lines: chat.lines.slice(SPAWNED.length), warnings: warnings().filter((entry) => entry.startsWith("[codex-app-chat]")) }, {
    lines: ["user sleep 30", "result interrupted error=true: Codex turn was interrupted", "user next", "assistant Here.", "result completed error=false"],
    warnings: [],
  });
});
