// # What a small pass does not load
//
// The SDK loads a box's own agent context by default — `AGENTS.md`, the generated
// agent guide, `.claude/rules/`. For the reactor, procedure runs and chat that is
// the design. For the small structured passes (chat review, retro observation,
// triage, the procedure judge) it is pure cost: measured on the test box it is
// **~9,700 always-loaded words on every invocation**, and a pass emitting a title
// or a yes/no verdict cannot use any of it
// (`issues/code-quality/2026-07-30-structured-output-passes-load-full-box-context.md`).
//
// `loadBoxContext: false` is how a call site opts out. It reaches the SDK as an
// empty `settingSources`. Every other run loads the box's project settings
// (`AGENTS.md`, `.claude/rules/`, `.claude/skills/`, the box hooks) and nothing
// from the host user's `~/.claude`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { buildQueryOptions, type RunAgentOptions } from "../../../../src/core/agent/invoke/run.js";
import { invariant } from "../../../../src/shared/invariant.js";
import { boxSessionSettings } from "../../../../src/core/agent/box-session-settings.js";

const CONTEXT = { env: {}, maxTurns: 4, binaryPath: null, text: { system: "", instructions: null } };
const RUN = { boxRoot: "/box", systemPrompt: "", prompt: "hi" };

function optionsFor(extra: Partial<RunAgentOptions>) {
  return buildQueryOptions({ ...RUN, ...extra }, CONTEXT);
}

/** The `settings` object of the built options (the SDK also accepts a settings file path). */
function settingsFor(extra: Partial<RunAgentOptions>) {
  const { settings } = optionsFor(extra);
  invariant(typeof settings === "object", "settings is an object");
  return settings;
}

// Opting out sets an empty `settingSources`; the default and an explicit `true`
// load only the `project` source.
void test("Opting out sets an empty settingSources; the default and an explicit true loa...", async (t) => {
  t.check(optionsFor({ loadBoxContext: false }).settingSources, []);

  t.check(optionsFor({}).settingSources, [
    "project",
  ]);

  t.check(optionsFor({ loadBoxContext: true }).settingSources, [
    "project",
  ]);
});

// The server's Claude login can carry claude.ai connectors (Gmail, Calendar,
// Drive) for one person's account. A box agent must never get them
// (`issues/closed/bugs/2026-10-08-box-chat-agent-inherits-host-claude-account-connectors.md`),
// so every run turns them off with a flag-level setting. The CLI also loads every
// `CLAUDE.md` in the directories above its working directory, which for a box
// under the host's home directory includes `~/.claude/CLAUDE.md`; those files are
// excluded by path.
void test("The server's Claude login can carry claude.ai connectors (Gmail, Calendar, Dr...", async (t) => {
  t.check(optionsFor({}).settings, {
    disableClaudeAiConnectors: true,
    claudeMdExcludes: [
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

  t.check(settingsFor({ loadBoxContext: false }).disableClaudeAiConnectors, true);
});

// The same host-account built-ins a chat may not use (scheduling, push, the
// account's projects and artifacts; `test/services/claude-chat.test.ts` lists
// them) are off for agent runs too, including runs without box context. The
// list itself is pinned there; this checks only that a run spreads it.
void test("The same host-account built-ins a chat may not use (scheduling, push, the acc...", async (t) => {
  t.check(
    optionsFor({ loadBoxContext: false }).disallowedTools,
    boxSessionSettings({ boxRoot: "/box", loadBoxContext: false }).disallowedTools,
  );
});

// The inline settings above go to Claude Code over stdin, not as a
// `--settings` argument any user of the host can read in a process listing.
void test("A run sends its inline settings over stdin, off the command line", async (t) => {
  t.check(optionsFor({ loadBoxContext: true }).settingsDelivery, "initialize");
  t.check(optionsFor({ loadBoxContext: false }).settingsDelivery, "initialize");
});

// ## The cache lifetimes follow who reads the text again
//
// The next job of the box reads the system prompt, so it stays for an hour; the
// rest of a run is read only by that run, and five minutes costs less to write.
// A pass without box context shares nothing, so all of it lasts five minutes.
void test("A run's own messages are cached for five minutes", async (t) => {
  t.check(optionsFor({}).env?.["CLAUDE_CODE_MESSAGES_PROMPT_CACHE_TTL"], "5m");
  t.check(settingsFor({}).promptCacheTtl, undefined);
  t.check(settingsFor({ loadBoxContext: false }).promptCacheTtl, "5m");
  t.check(optionsFor({ loadBoxContext: false }).env?.["CLAUDE_CODE_MESSAGES_PROMPT_CACHE_TTL"], undefined);
});

// A pass that may use no tools gets its caller's text as its whole system
// prompt, without Claude Code's own, which is about using them.
void test("A pass without tools has only its own system prompt", async (t) => {
  const context = { ...CONTEXT, text: { system: "Judge this.", instructions: null } };
  t.check(buildQueryOptions({ ...RUN, loadBoxContext: false, tools: [] }, context).systemPrompt, "Judge this.");
  t.check(buildQueryOptions({ ...RUN, loadBoxContext: false }, context).systemPrompt, { type: "preset", preset: "claude_code", append: "Judge this." });
});
