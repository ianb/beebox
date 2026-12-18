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

type BoxSessionSettings = Required<Pick<Options, "settingSources" | "settings" | "settingsDelivery" | "disallowedTools">>;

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
 * adds its own trailers, so a `Co-Authored-By` line is noise.
 *
 * The inline `settings` reach Claude Code over stdin (`settingsDelivery:
 * "initialize"`), not as a `--settings` argument that every user of the host
 * can read in a process listing; leaving it unset is deprecated and printed
 * a warning on every run. It needs Claude Code 2.1.327 or newer, which the
 * SDK's bundled binary is (`sdk-binary-path.ts`), and it refuses a caller's
 * own `--settings` in `extraArgs`, which no caller passes.
 */
export function boxSessionSettings(
  { boxRoot, loadBoxContext }: { boxRoot: string; loadBoxContext: boolean },
): BoxSessionSettings {
  return {
    settingSources: loadBoxContext ? ["project"] : [],
    settings: {
      disableClaudeAiConnectors: true,
      claudeMdExcludes: ancestorInstructionFiles(boxRoot),
      attribution: { commit: "", pr: "", sessionUrl: false },
    },
    settingsDelivery: "initialize",
    disallowedTools: [...HOST_ACCOUNT_TOOLS],
  };
}
