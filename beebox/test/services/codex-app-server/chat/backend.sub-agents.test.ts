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
import { agentMessage, fileChangeItem, spawnItem, turnCompleted, turnStarted } from "./frames.js";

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
    'task settled thr-child completed "Build the reading-log view"',
    "level []",
  ]);
});

// Validation errors make the settle `failed` even though Codex said
// `completed`, and the validator's reason is prepended to the next parent
// `turn/start` input, so the parent reads why.
void test("A child edit that fails validation settles failed and the reason reaches the next parent input", async (t) => {
  consoleLines(t, "warn");
  const chat = await startChat(t, {});
  // A trick script outside its subdirectory always fails validation.
  await chat.box.write("tricks/scripts/loose.ts", "export {};\n");
  await spawnChild(chat);
  chat.emit(
    fileChangeItem(CHILD, { turnId: "child-1", id: "fc-1", paths: [chat.box.path("tricks/scripts/loose.ts")] }),
    turnCompleted(CHILD, { id: "child-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(10);
  t.check(chat.lines.slice(SPAWNED.length), [
    'task progress thr-child "Build the reading-log view"',
    'task settled thr-child failed "Build the reading-log view" (Bee Box validation failed)',
    "level []",
  ]);
  chat.send("how did it go?");
  await chat.connection.requested("turn/start", 2);
  t.check(chat.connection.requests.filter((r) => r.operation === "turn/start")[1]?.params["input"], [
    {
      type: "text",
      text: "Sub-agent thr-child ended, but Bee Box validation failed for files it changed:\nTrick scripts must be in a subdirectory: tricks/scripts/<name>/index.ts, not directly in tricks/scripts/",
      text_elements: [],
    },
    { type: "text", text: "how did it go?", text_elements: [] },
  ]);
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
    'task settled thr-child failed "Build the reading-log view"',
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
});
