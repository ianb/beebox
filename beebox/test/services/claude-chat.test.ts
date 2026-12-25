// # ChatBackend service
//
// `ChatBackend.start(opts)` returns a `ChatBackendRun` — a handle on a
// long-lived `query()` call against `@anthropic-ai/claude-agent-sdk`. This file
// covers the pure option and warm-pool rules of the real adapter.

import { test } from "tap";
import type { SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import "@ianbicking/tap-check/tap";
import { buildQueryOptions, warmSlotKey, warmCompatible } from "../../src/services/claude-chat/core.js";
import { buildRunFromQuery } from "../../src/services/claude-chat/claude-run.js";
import { createAsyncIterableQueue } from "../../src/services/claude-chat-queue.js";

// ## Query options
//
// The real Claude adapter forwards the exact BBX environment supplied by the
// session starter to the SDK query options, with two switches of its own: no
// call to name the session, and no token line that differs between processes.
void test("The real Claude adapter forwards the exact BBX environment supplied by the se...", async (t) => {
  const exactEnv = {
    PATH: "/repo/beebox/bin:/usr/bin",
    BBX_SERVER_URL: "http://127.0.0.1:3210",
    BBX_AGENT_TOKEN: "agent-token",
  };
  const built = buildQueryOptions({
    cwd: "/tmp/box",
    systemPrompt: "system",
    resumeSessionId: "sess-abc",
    env: exactEnv,
  });
  t.check(built.queryOptions.env, {
    PATH: "/repo/beebox/bin:/usr/bin",
    BBX_SERVER_URL: "http://127.0.0.1:3210",
    BBX_AGENT_TOKEN: "agent-token",
    CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1",
    CLAUDE_CODE_TOTAL_TOKENS_REMINDER: "off",
  });
});

// A chat session loads the box's project settings (`AGENTS.md`, rules, skills,
// hooks) and nothing from the host user's `~/.claude` or any directory above the
// box. It also turns off the
// claude.ai connectors of the server's Claude login, which belong to one person
// (`issues/closed/bugs/2026-10-08-box-chat-agent-inherits-host-claude-account-connectors.md`).
void test("A chat session loads the box's project settings (AGENTS.md, rules, skills, ho...", async (t) => {
  const isolated = buildQueryOptions({ cwd: "/tmp/box", systemPrompt: "system", env: {} });
  t.check(isolated.queryOptions.settingSources, [
    "project",
  ]);

  t.check(isolated.queryOptions.settings, {
    disableClaudeAiConnectors: true,
    claudeMdExcludes: [
      "/tmp/CLAUDE.md",
      "/tmp/AGENTS.md",
      "/tmp/CLAUDE.local.md",
      "/tmp/.claude/CLAUDE.md",
      "/tmp/.claude/AGENTS.md",
      "/tmp/.claude/rules/**",
      "/CLAUDE.md",
      "/AGENTS.md",
      "/CLAUDE.local.md",
      "/.claude/CLAUDE.md",
      "/.claude/AGENTS.md",
      "/.claude/rules/**",
    ],
    attribution: { commit: "", pr: "", sessionUrl: false },
    disableBundledSkills: true,
    skillOverrides: { "plugin-authoring": "off" },
    disableWorkflows: true,
    includeGitInstructions: false,
  });

  // Claude Code's built-ins that act through the host's Claude account are off in
  // every chat: scheduled and cloud routines, pushes to the account's devices, and
  // the account's projects, artifacts, designs and feedback. A box agent once sent
  // a test push through `PushNotification` to the host account's phone
  // (`issues/closed/bugs/2026-10-09-box-chat-agent-has-host-schedule-and-push-tools.md`).
  // Subagent tools (`Agent`, `SendMessage`, `TaskStop`) stay; three of the engine's
  // own subagents, for code and for the terminal, do not.

  t.check(isolated.queryOptions.disallowedTools, [
    "CronCreate",
    "CronDelete",
    "CronList",
    "ScheduleWakeup",
    "RemoteTrigger",
    "PushNotification",
    "ReadNotifications",
    "Artifact",
    "Projects",
    "ClaudeDesign",
    "DesignSync",
    "SendFeedback",
    "Agent(claude)",
    "Agent(Plan)",
    "Agent(statusline-setup)",
  ]);

  // The built-ins are an allow list, so a new engine version adds none unseen.
  // `ListAgents` is out: it lists the host account's other sessions.
  t.check(isolated.queryOptions.tools, [
    "Agent",
    "Bash",
    "Edit",
    "Monitor",
    "Read",
    "SendMessage",
    "Skill",
    "TaskStop",
    "ToolSearch",
    "WebFetch",
    "WebSearch",
    "Write",
  ]);
});

// The box's instructions go before the chat's own text in the system prompt, and
// a warm process that has other instructions does not serve the chat.
void test("The box's instructions come first in a chat's system prompt", async (t) => {
  const start = { cwd: "/tmp/box", systemPrompt: "chat text", boxInstructions: "box text", env: {} };
  t.check(buildQueryOptions(start).queryOptions.systemPrompt, { type: "preset", preset: "claude_code", append: "box text\n\nchat text", snapshot: false });
  t.check(warmCompatible(start, { ...start, boxInstructions: "edited box text" }), false);
});

// A landmark chat runs with `cwd` in the landmark's directory and passes the box
// root separately. The exclude list starts above the box root, so the box's own
// root `AGENTS.md` and `.claude/rules/` still load; computed from `cwd`, they were
// excluded (`issues/bugs/2026-10-09-landmark-chats-exclude-box-root-instructions.md`).
void test("A landmark chat runs with cwd in the landmark's directory and passes the box...", async (t) => {
  const landmark = buildQueryOptions({ cwd: "/tmp/box/_content/course", boxRoot: "/tmp/box", systemPrompt: "system", env: {} });
  const settings = landmark.queryOptions.settings;
  if (typeof settings !== "object" || !settings.claudeMdExcludes) throw new Error("landmark chat has no claudeMdExcludes");
  const excluded = settings.claudeMdExcludes;
  t.check({ cwd: landmark.queryOptions.cwd, rootExcluded: excluded.includes("/tmp/box/AGENTS.md"), rulesExcluded: excluded.includes("/tmp/box/.claude/rules/**"), aboveExcluded: excluded.includes("/tmp/AGENTS.md") }, {
    cwd: "/tmp/box/_content/course",
    rootExcluded: false,
    rulesExcluded: false,
    aboveExcluded: true,
  });
});

// ## A warm subprocess only ever serves the chat it was warmed for
//
// A warm slot has its session id baked in at spawn (`--session-id`), so the pool
// is keyed by chat. The unkeyed slot — `""` — is the speculative one, for a send
// that brings no id of its own.
void test("A warm slot has its session id baked in at spawn (--session-id), so the pool...", async (t) => {
  const base = { cwd: "/tmp", systemPrompt: "x", env: {} };
  const forChatA = { ...base, coinedSessionId: "aaaaaaaa-1111-4111-8111-111111111111" };
  const forChatB = { ...base, coinedSessionId: "bbbbbbbb-2222-4222-8222-222222222222" };

  t.check({ speculative: warmSlotKey(base), chatA: warmSlotKey(forChatA) }, {
    speculative: "",
    chatA: "aaaaaaaa-1111-4111-8111-111111111111",
  });

  // A slot warmed for one chat is refused for another, and the speculative slot is
  // refused for a chat that brought its own id — it would start the conversation
  // under the wrong one:

  t.check(
    {
      sameChat: warmCompatible(forChatA, forChatA),
      otherChat: warmCompatible(forChatA, forChatB),
      speculativeForCoined: warmCompatible(base, forChatA),
      coinedForSpeculative: warmCompatible(forChatA, base),
    },
    {
    sameChat: true,
    otherChat: false,
    speculativeForCoined: false,
    coinedForSpeculative: false,
  },
  );

  // The provider env is baked in too. A slot warmed before the owner turned
  // Claude Code telemetry off still carries telemetry on, so it is refused:

  t.check(
    {
      telemetryTurnedOff: warmCompatible(base, { ...base, env: { DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1" } }),
      unchanged: warmCompatible(base, { ...base, env: {} }),
    },
    {
    telemetryTurnedOff: false,
    unchanged: true,
  },
  );

  // The box root is baked in with the isolation settings, so a slot warmed for a
  // plain chat does not serve a landmark chat with the same `cwd`:

  t.check(
    {
      landmarkFromPlain: warmCompatible(base, { ...base, boxRoot: "/tmp" }),
      sameLandmark: warmCompatible({ ...base, boxRoot: "/tmp" }, { ...base, boxRoot: "/tmp" }),
    },
    {
    landmarkFromPlain: false,
    sameLandmark: true,
  },
  );
});

// ## `close` and `abort` differ in what they do to the SDK query
//
// `close` ends input and waits, and the CLI keeps running any background tasks.
// `abort` must end the query itself, or a run that stops with tasks live goes on
// working with its Bash calls refused.
void test("close ends only the input; abort closes the query", async (t) => {
  function makeRun() {
    const stream = createAsyncIterableQueue<SDKMessage>();
    const inputQueue = createAsyncIterableQueue<SDKUserMessage>();
    const calls: string[] = [];
    void (async () => {
      for await (const _ of inputQueue.iterable) continue;
      calls.push("input ended");
      stream.end();
    })();
    const run = buildRunFromQuery({
      q: {
        [Symbol.asyncIterator]: () => stream.iterable[Symbol.asyncIterator](),
        interrupt: async () => {},
        close: () => { calls.push("query closed"); stream.end(); },
      },
      opts: { cwd: "/tmp", env: {}, systemPrompt: "" },
      inputQueue,
      messageQueue: createAsyncIterableQueue<SDKMessage>(),
      sessionIdFilePath: null,
    });
    return { run, calls };
  }

  const gentle = makeRun();
  await gentle.run.close();
  t.check({ calls: gentle.calls, closed: gentle.run.closed }, { calls: ["input ended"], closed: true });

  const hard = makeRun();
  await hard.run.abort();
  t.check({ calls: hard.calls.toSorted(), closed: hard.run.closed }, { calls: ["input ended", "query closed"], closed: true });
});
