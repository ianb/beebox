// # Codex sub-agent tracker
//
// The tracker turns app-server notifications into beebox `task` and
// `task-level` messages for the parent thread's sub-agents (Track 2 of
// plan:codex-chat-app-server). Sequences follow the structure of the probe
// recordings (scratch/appserver-probe/log-spawn-*.jsonl) with synthetic ids
// and text. Each scenario prints one line per step: what the step was, then
// what the tracker produced.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import {
  trackSubAgents,
  type AppServerTurnStatus,
  type SubAgentFinalStatus,
  type SubAgentMessage,
  type SubAgentNotification,
  type SubAgentStep,
} from "../../../../src/services/codex-app-server/chat/sub-agents.js";

const PARENT = "thread-parent";

type Step =
  | { label: string; notification: SubAgentNotification }
  | { label: string; settle: { threadId: string; turnId: string; status: SubAgentFinalStatus; summary?: string } }
  | { label: string; advanceMs: number };

function turnStarted(threadId: string, turn: { id: string; rootTurnId: string | null }): Step {
  return {
    label: `turn/started ${threadId} ${turn.id}`,
    notification: { method: "turn/started", params: { threadId, turn: { ...turn, status: "inProgress" } } },
  };
}

function turnCompleted(threadId: string, turn: { id: string; rootTurnId: string; status: AppServerTurnStatus }): Step {
  return {
    label: `turn/completed ${threadId} ${turn.id} ${turn.status}`,
    notification: { method: "turn/completed", params: { threadId, turn } },
  };
}

function status(threadId: string, type: "idle" | "active"): Step {
  return {
    label: `status ${threadId} ${type}`,
    notification: { method: "thread/status/changed", params: { threadId, status: { type } } },
  };
}

function item(threadId: string, { turnId, type }: { turnId: string; type: string }): Step {
  return {
    label: `item ${threadId} ${type}`,
    notification: { method: "item/completed", params: { threadId, turnId, item: { type } } },
  };
}

interface SpawnSpec {
  sender: string;
  turnId: string;
  receivers: string[];
  prompt: string | null;
}

function spawnNotification(spec: SpawnSpec): SubAgentNotification {
  return {
    method: "item/completed",
    params: {
      threadId: spec.sender,
      turnId: spec.turnId,
      item: {
        type: "collabAgentToolCall",
        tool: "spawnAgent",
        senderThreadId: spec.sender,
        receiverThreadIds: spec.receivers,
        prompt: spec.prompt,
      },
    },
  };
}

function spawn(spec: SpawnSpec): Step {
  return { label: `spawn by ${spec.sender} → ${spec.receivers.join(",")}`, notification: spawnNotification(spec) };
}

function settle(threadId: string, opts: { turnId: string; status: SubAgentFinalStatus; summary?: string }): Step {
  return { label: `settle ${threadId} ${opts.turnId} ${opts.status}`, settle: { threadId, ...opts } };
}

function advance(advanceMs: number): Step {
  return { label: `clock +${advanceMs}ms`, advanceMs };
}

function describeMessage(message: SubAgentMessage): string {
  if (message.type === "task-level") return `level [${message.tasks.map((x) => `${x.taskId} "${x.description}"`).join(", ")}]`;
  const { phase, taskId, description, status: st, summary } = message.task;
  const parts = [`task ${phase} ${taskId}`, `"${description ?? ""}"`];
  if (st !== undefined) parts.push(st);
  if (summary !== undefined) parts.push(`(${summary})`);
  return parts.join(" ");
}

function describeStep(step: SubAgentStep): string[] {
  const out = step.messages.map(describeMessage);
  const end = step.nativeEnd;
  if (end !== null) out.push(`native end ${end.threadId} ${end.turnId} ${end.status} ${end.direct ? "direct" : "descendant"}`);
  return out;
}

/** Runs the steps through a fresh tracker; one `label → output` line per step. */
function run(steps: Step[]): string[] {
  let clock = 0;
  let nextId = 0;
  const tracker = trackSubAgents({ parentThreadId: PARENT, now: () => clock, newId: () => `id-${++nextId}` });
  return steps.map((s) => {
    let out: string[];
    if ("notification" in s) out = describeStep(tracker.handle(s.notification));
    else if ("settle" in s) {
      const result = tracker.settle(s.settle);
      out = result.settled ? result.messages.map(describeMessage) : ["dropped"];
    } else {
      clock += s.advanceMs;
      out = [];
    }
    return `${s.label} → ${out.length === 0 ? "nothing" : out.join("; ")}`;
  });
}

const PT1 = "turn-p1";
const PROMPT = "Build the reading-log view\nUse the existing list widget.";

// ## The probe's ordering
//
// Parent turn, spawn item, child idle, child active, child turn, child items,
// child idle, child turn/completed. `idle` is not the end: only the child's
// own turn/completed reports it, and the settle comes from the owner.
void test("observed ordering: idle before turn/completed does not end the child", (t) => {
  t.check(
    run([
      turnStarted(PARENT, { id: PT1, rootTurnId: PT1 }),
      item(PARENT, { turnId: PT1, type: "reasoning" }),
      spawn({ sender: PARENT, turnId: PT1, receivers: ["child-a"], prompt: PROMPT }),
      status("child-a", "idle"),
      status("child-a", "active"),
      turnStarted("child-a", { id: "turn-a1", rootTurnId: PT1 }),
      item(PARENT, { turnId: PT1, type: "agentMessage" }),
      turnCompleted(PARENT, { id: PT1, rootTurnId: PT1, status: "completed" }),
      item("child-a", { turnId: "turn-a1", type: "userMessage" }),
      item("child-a", { turnId: "turn-a1", type: "commandExecution" }),
      status("child-a", "idle"),
      turnCompleted("child-a", { id: "turn-a1", rootTurnId: PT1, status: "completed" }),
      settle("child-a", { turnId: "turn-a1", status: "completed", summary: "built" }),
    ]),
    [
      "turn/started thread-parent turn-p1 → nothing",
      "item thread-parent reasoning → nothing",
      'spawn by thread-parent → child-a → task started child-a "Build the reading-log view" running; level [child-a "Build the reading-log view"]',
      "status child-a idle → nothing",
      "status child-a active → nothing",
      "turn/started child-a turn-a1 → nothing",
      "item thread-parent agentMessage → nothing",
      "turn/completed thread-parent turn-p1 completed → nothing",
      'item child-a userMessage → task progress child-a "Build the reading-log view"',
      "item child-a commandExecution → nothing",
      "status child-a idle → nothing",
      "turn/completed child-a turn-a1 completed → native end child-a turn-a1 completed direct",
      'settle child-a turn-a1 completed → task settled child-a "Build the reading-log view" completed (built); level []',
    ],
  );
  t.end();
});

// The messages themselves: session_id is the parent thread, taskId the child
// thread, and each message takes the next injected id.
void test("message shape", (t) => {
  let nextId = 0;
  const tracker = trackSubAgents({ parentThreadId: PARENT, now: () => 0, newId: () => `id-${++nextId}` });
  tracker.handle({ method: "turn/started", params: { threadId: PARENT, turn: { id: PT1, rootTurnId: PT1, status: "inProgress" } } });
  const spawned = spawnNotification({ sender: PARENT, turnId: PT1, receivers: ["child-a"], prompt: "Check the links" });
  t.check(tracker.handle(spawned), {
    messages: [
      {
        type: "task",
        session_id: PARENT,
        uuid: "id-1",
        task: { phase: "started", taskId: "child-a", description: "Check the links", status: "running" },
      },
      { type: "task-level", session_id: PARENT, uuid: "id-2", tasks: [{ taskId: "child-a", description: "Check the links" }] },
    ],
    nativeEnd: null,
  });
  t.end();
});

const SPAWN_A = spawn({ sender: PARENT, turnId: PT1, receivers: ["child-a"], prompt: "Fix the import" });

void test("table: child lifecycles", async (t) => {
  const cases: Array<{ name: string; steps: Step[]; expected: string[] }> = [
    {
      // A later turn/started on a settled child makes it live again.
      name: "reopen after settle",
      steps: [
        turnStarted(PARENT, { id: PT1, rootTurnId: PT1 }),
        SPAWN_A,
        turnStarted("child-a", { id: "turn-a1", rootTurnId: PT1 }),
        turnCompleted("child-a", { id: "turn-a1", rootTurnId: PT1, status: "completed" }),
        settle("child-a", { turnId: "turn-a1", status: "completed" }),
        turnStarted("child-a", { id: "turn-a2", rootTurnId: PT1 }),
        turnCompleted("child-a", { id: "turn-a2", rootTurnId: PT1, status: "failed" }),
        settle("child-a", { turnId: "turn-a2", status: "failed" }),
      ],
      expected: [
        "turn/started thread-parent turn-p1 → nothing",
        'spawn by thread-parent → child-a → task started child-a "Fix the import" running; level [child-a "Fix the import"]',
        "turn/started child-a turn-a1 → nothing",
        "turn/completed child-a turn-a1 completed → native end child-a turn-a1 completed direct",
        'settle child-a turn-a1 completed → task settled child-a "Fix the import" completed; level []',
        'turn/started child-a turn-a2 → task started child-a "Fix the import" running; level [child-a "Fix the import"]',
        "turn/completed child-a turn-a2 failed → native end child-a turn-a2 failed direct",
        'settle child-a turn-a2 failed → task settled child-a "Fix the import" failed; level []',
      ],
    },
    {
      // A completion for an earlier turn, after the child started a newer
      // one, is not the native end of the running turn.
      name: "late completion for an old turn",
      steps: [
        turnStarted(PARENT, { id: PT1, rootTurnId: PT1 }),
        SPAWN_A,
        turnStarted("child-a", { id: "turn-a1", rootTurnId: PT1 }),
        turnStarted("child-a", { id: "turn-a2", rootTurnId: PT1 }),
        turnCompleted("child-a", { id: "turn-a1", rootTurnId: PT1, status: "completed" }),
        turnCompleted("child-a", { id: "turn-a2", rootTurnId: PT1, status: "completed" }),
      ],
      expected: [
        "turn/started thread-parent turn-p1 → nothing",
        'spawn by thread-parent → child-a → task started child-a "Fix the import" running; level [child-a "Fix the import"]',
        "turn/started child-a turn-a1 → nothing",
        "turn/started child-a turn-a2 → nothing",
        "turn/completed child-a turn-a1 completed → nothing",
        "turn/completed child-a turn-a2 completed → native end child-a turn-a2 completed direct",
      ],
    },
    {
      // The owner was still validating turn A when turn B started: A's settle
      // is dropped and the child stays live for B.
      name: "settle dropped because a newer turn started",
      steps: [
        turnStarted(PARENT, { id: PT1, rootTurnId: PT1 }),
        SPAWN_A,
        turnStarted("child-a", { id: "turn-a1", rootTurnId: PT1 }),
        turnCompleted("child-a", { id: "turn-a1", rootTurnId: PT1, status: "completed" }),
        turnStarted("child-a", { id: "turn-a2", rootTurnId: PT1 }),
        settle("child-a", { turnId: "turn-a1", status: "completed" }),
        turnCompleted("child-a", { id: "turn-a2", rootTurnId: PT1, status: "completed" }),
        settle("child-a", { turnId: "turn-a2", status: "completed" }),
      ],
      expected: [
        "turn/started thread-parent turn-p1 → nothing",
        'spawn by thread-parent → child-a → task started child-a "Fix the import" running; level [child-a "Fix the import"]',
        "turn/started child-a turn-a1 → nothing",
        "turn/completed child-a turn-a1 completed → native end child-a turn-a1 completed direct",
        "turn/started child-a turn-a2 → nothing",
        "settle child-a turn-a1 completed → dropped",
        "turn/completed child-a turn-a2 completed → native end child-a turn-a2 completed direct",
        'settle child-a turn-a2 completed → task settled child-a "Fix the import" completed; level []',
      ],
    },
    {
      // Codex `interrupted` is beebox `stopped`.
      name: "interrupted maps to stopped",
      steps: [
        turnStarted(PARENT, { id: PT1, rootTurnId: PT1 }),
        SPAWN_A,
        turnStarted("child-a", { id: "turn-a1", rootTurnId: PT1 }),
        turnCompleted("child-a", { id: "turn-a1", rootTurnId: PT1, status: "interrupted" }),
        settle("child-a", { turnId: "turn-a1", status: "stopped" }),
      ],
      expected: [
        "turn/started thread-parent turn-p1 → nothing",
        'spawn by thread-parent → child-a → task started child-a "Fix the import" running; level [child-a "Fix the import"]',
        "turn/started child-a turn-a1 → nothing",
        "turn/completed child-a turn-a1 interrupted → native end child-a turn-a1 stopped direct",
        'settle child-a turn-a1 stopped → task settled child-a "Fix the import" stopped; level []',
      ],
    },
  ];
  for (const c of cases) await t.test(c.name, async (tt) => tt.check(run(c.steps), c.expected));
});

// ## Nested spawn
//
// The child spawns a grandchild, and the grandchild's turn/started (root: the
// parent's turn) arrives before anything names it. It holds the run as a
// descendant and its end is not wake-eligible. The child's own spawn item does
// not make it direct (its sender is the child); only a spawn sent by the
// parent does.
void test("nested spawn: a grandchild seen first is a descendant until the parent names it", (t) => {
  t.check(
    run([
      turnStarted(PARENT, { id: PT1, rootTurnId: PT1 }),
      SPAWN_A,
      turnStarted("child-a", { id: "turn-a1", rootTurnId: PT1 }),
      turnStarted("grandchild", { id: "turn-g1", rootTurnId: PT1 }),
      spawn({ sender: "child-a", turnId: "turn-a1", receivers: ["grandchild"], prompt: "Inner task" }),
      turnCompleted("grandchild", { id: "turn-g1", rootTurnId: PT1, status: "completed" }),
      settle("grandchild", { turnId: "turn-g1", status: "completed" }),
      turnStarted("grandchild", { id: "turn-g2", rootTurnId: PT1 }),
      spawn({ sender: PARENT, turnId: PT1, receivers: ["grandchild"], prompt: "Adopted task" }),
      turnCompleted("grandchild", { id: "turn-g2", rootTurnId: PT1, status: "completed" }),
    ]),
    [
      "turn/started thread-parent turn-p1 → nothing",
      'spawn by thread-parent → child-a → task started child-a "Fix the import" running; level [child-a "Fix the import"]',
      "turn/started child-a turn-a1 → nothing",
      'turn/started grandchild turn-g1 → task started grandchild "Codex sub-agent" running; level [child-a "Fix the import", grandchild "Codex sub-agent"]',
      'spawn by child-a → grandchild → task progress child-a "Fix the import"',
      "turn/completed grandchild turn-g1 completed → native end grandchild turn-g1 completed descendant",
      'settle grandchild turn-g1 completed → task settled grandchild "Codex sub-agent" completed; level [child-a "Fix the import"]',
      'turn/started grandchild turn-g2 → task started grandchild "Codex sub-agent" running; level [child-a "Fix the import", grandchild "Codex sub-agent"]',
      'spawn by thread-parent → grandchild → level [child-a "Fix the import", grandchild "Adopted task"]',
      "turn/completed grandchild turn-g2 completed → native end grandchild turn-g2 completed direct",
    ],
  );
  t.end();
});

// A turn/started whose root is not a parent turn is not this chat's work.
void test("an unrelated thread is ignored", (t) => {
  t.check(
    run([
      turnStarted(PARENT, { id: PT1, rootTurnId: PT1 }),
      turnStarted("stranger", { id: "turn-s1", rootTurnId: "turn-other" }),
      turnStarted("orphan", { id: "turn-o1", rootTurnId: null }),
      item("stranger", { turnId: "turn-s1", type: "agentMessage" }),
      turnCompleted("stranger", { id: "turn-s1", rootTurnId: "turn-other", status: "completed" }),
    ]),
    [
      "turn/started thread-parent turn-p1 → nothing",
      "turn/started stranger turn-s1 → nothing",
      "turn/started orphan turn-o1 → nothing",
      "item stranger agentMessage → nothing",
      "turn/completed stranger turn-s1 completed → nothing",
    ],
  );
  t.end();
});

// ## Progress throttle
//
// At most one progress event per child per 30 s, with an injected clock.
void test("progress is throttled per child", (t) => {
  const SPAWN_B = spawn({ sender: PARENT, turnId: PT1, receivers: ["child-b"], prompt: "Second job" });
  t.check(
    run([
      turnStarted(PARENT, { id: PT1, rootTurnId: PT1 }),
      SPAWN_A,
      SPAWN_B,
      turnStarted("child-a", { id: "turn-a1", rootTurnId: PT1 }),
      item("child-a", { turnId: "turn-a1", type: "reasoning" }),
      item("child-b", { turnId: "turn-b1", type: "reasoning" }),
      advance(29_999),
      item("child-a", { turnId: "turn-a1", type: "commandExecution" }),
      advance(1),
      item("child-a", { turnId: "turn-a1", type: "fileChange" }),
      item("child-a", { turnId: "turn-a1", type: "agentMessage" }),
    ]),
    [
      "turn/started thread-parent turn-p1 → nothing",
      'spawn by thread-parent → child-a → task started child-a "Fix the import" running; level [child-a "Fix the import"]',
      'spawn by thread-parent → child-b → task started child-b "Second job" running; level [child-a "Fix the import", child-b "Second job"]',
      "turn/started child-a turn-a1 → nothing",
      'item child-a reasoning → task progress child-a "Fix the import"',
      'item child-b reasoning → task progress child-b "Second job"',
      "clock +29999ms → nothing",
      "item child-a commandExecution → nothing",
      "clock +1ms → nothing",
      'item child-a fileChange → task progress child-a "Fix the import"',
      "item child-a agentMessage → nothing",
    ],
  );
  t.end();
});

// ## Label
//
// The first non-blank line of the spawn prompt, cut to 80 characters; with no
// prompt or a blank one, "Codex sub-agent".
void test("label from the spawn prompt, with a fallback", (t) => {
  const long = `${"x".repeat(85)}\nsecond line`;
  t.check(
    run([
      spawn({ sender: PARENT, turnId: PT1, receivers: ["c1"], prompt: null }),
      spawn({ sender: PARENT, turnId: PT1, receivers: ["c2"], prompt: "  \n\n  Write tests  \nmore" }),
      spawn({ sender: PARENT, turnId: PT1, receivers: ["c3"], prompt: long }),
      spawn({ sender: PARENT, turnId: PT1, receivers: ["c4"], prompt: " \n " }),
    ]).map((line) => line.replace(/; level .*$/, "")),
    [
      'spawn by thread-parent → c1 → task started c1 "Codex sub-agent" running',
      'spawn by thread-parent → c2 → task started c2 "Write tests" running',
      `spawn by thread-parent → c3 → task started c3 "${"x".repeat(80)}" running`,
      'spawn by thread-parent → c4 → task started c4 "Codex sub-agent" running',
    ],
  );
  t.end();
});
