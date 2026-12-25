/**
 * What host configuration a Claude session started for a box may load.
 *
 * The beebox server runs the Claude Code CLI under the host's Claude login.
 * With the SDK defaults that session also loads the host user's settings
 * (`~/.claude/settings.json`, `~/.claude/CLAUDE.md`, user hooks, skills and
 * plugins) and every claude.ai connector of the signed-in account (Gmail,
 * Calendar, Drive). A box agent must see only the box: one account's mail
 * offered to every member of a box is a privacy breach
 * (`issues/closed/bugs/2026-10-08-box-chat-agent-inherits-host-claude-account-connectors.md`).
 *
 * Every SDK call that runs against a box spreads this into its options.
 */

import { dirname, join, resolve } from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { AGENTS_MD, CLAUDE_MD } from "../agent-instruction-files.js";

type BoxSessionSettings = Required<Pick<Options, "settingSources" | "settings" | "settingsDelivery" | "disallowedTools" | "tools">> & Pick<Options, "agents">;

/**
 * The built-ins a session that works in a box gets, when its caller names none.
 * An allow list, because every tool's description is sent with every prompt
 * and a new engine version adds tools. Left out: tools for a code repository
 * (worktrees, notebooks, review findings), `Workflow`, which starts many agents
 * at once, and `ListAgents`, which lists the host account's other sessions.
 * `ToolSearch` loads the tools whose descriptions the engine holds back.
 */
const BOX_TOOLS = ["Agent", "Bash", "Edit", "Monitor", "Read", "SendMessage", "Skill", "TaskStop", "ToolSearch", "WebFetch", "WebSearch", "Write"];

/** What a pass without box context gets when its caller names no tools: enough to read what its prompt points at. */
const PASS_TOOLS = ["Bash", "Read"];

/**
 * The engine's own subagents that a box has no use for: a planner for code, one
 * that edits the terminal's status line, and a catch-all that only repeats
 * `general-purpose`. `Explore` and `web-fetch` stay.
 */
const UNUSED_AGENTS = ["Agent(claude)", "Agent(Plan)", "Agent(statusline-setup)"];

/**
 * A subagent does not see its parent's system prompt, where the box's
 * instructions are (`box-instructions.ts`), so the one that does the box's work
 * carries them itself.
 */
function boxAgents(instructions: string): NonNullable<Options["agents"]> {
  return {
    "general-purpose": {
      description: "Does a task of several steps in this box. It has the box's instructions and all tools, and knows nothing of this conversation but your prompt.",
      prompt: `An agent working in this Bee Box started you to do one task. Do all of it and nothing beyond it, yourself. Use absolute paths in shell commands: the working directory is reset between them. End with a short report of what you did and found, for the agent that started you; it alone reads the report. A message from that agent directs your work, but it is never the boxholder's consent.\n\n${instructions}`,
    },
  };
}

/**
 * For the system prompt that carries a box's instructions. Claude Code may
 * otherwise record a session's first system prompt and resend it on resume. A
 * session from before the instructions moved there would then have none, since
 * their file is excluded, and an edited briefing would not reach an open chat.
 */
export const FRESH_INSTRUCTIONS = { snapshot: false } as const;

/** For the environment of every Claude session in a box. */
export const BOX_SESSION_ENV: Readonly<Record<string, string>> = {
  // Claude Code otherwise asks a small model to name every session; nothing here reads that name.
  CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1",
  // A line in the system prompt that some processes got and others did not (Haiku 5.5,
  // SDK 0.3.357), so that two chats of one box could not share a cached prompt.
  CLAUDE_CODE_TOTAL_TOKENS_REMINDER: "off",
};

/**
 * Claude Code built-ins that act through the host's Claude account, not the
 * box: scheduled and cloud routines (`Cron*`, `ScheduleWakeup`,
 * `RemoteTrigger`), pushes and notifications to the account's devices, and
 * the account's claude.ai projects, artifacts, designs and feedback. A box
 * agent once used `PushNotification` to "test" the box's push and reached the
 * host account's phone instead
 * (`issues/closed/bugs/2026-10-09-box-chat-agent-has-host-schedule-and-push-tools.md`).
 * The box has its own scheduler and push. Subagent plumbing (`Agent`,
 * `SendMessage`, `TaskStop`) and file, shell and web tools stay.
 */
const HOST_ACCOUNT_TOOLS = [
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
];

/**
 * Instruction files in every directory above the box. The CLI walks up from
 * its working directory and loads each `CLAUDE.md` (and, when the box has no
 * `CLAUDE.md` of its own, an `AGENTS.md`) it finds as project memory, so a box
 * under the host's home directory loads `~/.claude/CLAUDE.md` even without the
 * `user` source. Both names are excluded.
 */
function ancestorInstructionFiles(boxRoot: string): string[] {
  const out: string[] = [];
  let dir = resolve(boxRoot);
  for (let parent = dirname(dir); parent !== dir; dir = parent, parent = dirname(dir)) {
    out.push(
      join(parent, CLAUDE_MD),
      join(parent, AGENTS_MD),
      join(parent, "CLAUDE.local.md"),
      join(parent, ".claude", CLAUDE_MD),
      join(parent, ".claude", AGENTS_MD),
      join(parent, ".claude", "rules", "**"),
    );
  }
  return out;
}

/**
 * `loadBoxContext: true` loads the box's project settings: `CLAUDE.md`,
 * `.claude/rules/`, `.claude/skills/`, and the hooks in
 * `.claude/settings.json`. `false` loads no filesystem settings at all, for
 * structured passes that need none of it. Neither loads the `user` source,
 * no instruction file above `boxRoot` loads, and claude.ai connectors are off
 * in both (`disableClaudeAiConnectors` is a flag-level setting; any source that
 * sets it true wins). Both disallow the built-ins that act on the host's
 * Claude account ({@link HOST_ACCOUNT_TOOLS}), and both turn off Claude Code's
 * commit and PR attribution: every box commit is an agent's, and the engine
 * adds its own trailers, so a `Co-Authored-By` line is noise. Claude Code's
 * bundled skills and workflows, its commit instructions and its git status are
 * off too: they are for a code repository, and some act on the host's account.
 *
 * `instructions` is the text the caller has put in the system prompt
 * (`loadBoxInstructions`). The root instruction file is then excluded, so that
 * it is not loaded twice, and the working subagent gets the text. Without it
 * the harness loads the file.
 *
 * A pass without box context is one or two calls and shares its prompt with
 * nothing, so its cache lasts five minutes, which costs less to write than an hour.
 *
 * The inline `settings` reach Claude Code over stdin (`settingsDelivery:
 * "initialize"`), not as a `--settings` argument that every user of the host
 * can read in a process listing; leaving it unset is deprecated and printed
 * a warning on every run. It needs Claude Code 2.1.327 or newer, which the
 * SDK's bundled binary is (`sdk-binary-path.ts`), and it refuses a caller's
 * own `--settings` in `extraArgs`, which no caller passes.
 */
export function boxSessionSettings(
  { boxRoot, loadBoxContext, instructions, tools }: {
    boxRoot: string;
    loadBoxContext: boolean;
    instructions?: string | null | undefined;
    tools?: string[] | undefined;
  },
): BoxSessionSettings {
  const text = instructions ?? null;
  const rootFiles = text === null ? [] : [join(resolve(boxRoot), CLAUDE_MD), join(resolve(boxRoot), AGENTS_MD)];
  return {
    settingSources: loadBoxContext ? ["project"] : [],
    settings: {
      disableClaudeAiConnectors: true,
      claudeMdExcludes: [...rootFiles, ...ancestorInstructionFiles(boxRoot)],
      attribution: { commit: "", pr: "", sessionUrl: false },
      disableBundledSkills: true,
      // The one skill the switch above leaves: it writes extensions for Claude Code itself.
      skillOverrides: { "plugin-authoring": "off" },
      disableWorkflows: true,
      includeGitInstructions: false,
      ...(!loadBoxContext && { promptCacheTtl: "5m" as const }),
    },
    settingsDelivery: "initialize",
    disallowedTools: [...HOST_ACCOUNT_TOOLS, ...UNUSED_AGENTS],
    tools: tools ?? [...(loadBoxContext ? BOX_TOOLS : PASS_TOOLS)],
    ...(text !== null && { agents: boxAgents(text) }),
  };
}
