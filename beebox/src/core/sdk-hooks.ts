/**
 * In-process SDK hook callbacks, for hooks that need no shell. Checking files
 * after an edit is not here: the installed plugins run `bbx validate --hook`
 * (`cli/validate-hook/command.ts`).
 */

import type {
  HookCallbackMatcher,
  HookJSONOutput,
} from "@anthropic-ai/claude-agent-sdk";
import { isRecord } from "./card-io.js";

/** Best-effort extraction of the shell `command` from a Bash tool input. */
function extractCommand(toolInput: unknown): string | null {
  if (!isRecord(toolInput)) return null;
  const cmd = toolInput.command;
  return typeof cmd === "string" ? cmd : null;
}

/**
 * True for a `git mv` that moves box content (a `store/` path or a `.card`).
 * Plain command-string match — a nudge tolerates false negatives on exotic
 * invocations, and requiring a store/.card token avoids false positives.
 */
function isGitMvOnBoxContent(command: string): boolean {
  if (!/\bgit\s+mv\b/.test(command)) return false;
  return /(^|\s|\/)store\//.test(command) || /\.card\b/.test(command);
}

const GIT_MV_NUDGE =
  "You're using `git mv` on box content. `git mv` relocates files but does NOT " +
  "rewrite inbound references, so links/refs pointing at the moved content will " +
  "dangle. Prefer `bbx mv` — it moves the files AND rewrites every reference, " +
  "including inline links in `.md` dossiers. Use plain `git mv` only if you " +
  "intentionally want to move without updating references.";

/**
 * PreToolUse hook for Bash: when the agent reaches for `git mv` on box content,
 * suggest `bbx mv` instead (which rewrites inbound references). Advisory only —
 * it injects context, never blocks, since `git mv` is occasionally what's
 * wanted (a move where references should NOT follow).
 */
export function gitMvNudgeHook(): HookCallbackMatcher {
  return {
    matcher: "Bash",
    hooks: [
      async (input): Promise<HookJSONOutput> => {
        if (input.hook_event_name !== "PreToolUse") return {};
        const pre = input;
        const command = extractCommand(pre.tool_input);
        if (command === null || !isGitMvOnBoxContent(command)) return {};
        return {
          hookSpecificOutput: {
            hookEventName: "PreToolUse",
            additionalContext: GIT_MV_NUDGE,
          },
        };
      },
    ],
  };
}
