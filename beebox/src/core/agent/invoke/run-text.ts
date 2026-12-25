/**
 * Where a Claude run's text goes: the system prompt or the first message.
 *
 * The prompt cache matches from the start of the prompt, and Claude Code marks
 * one end point for it after the system prompt. A run that works in the box
 * therefore keeps there only what every job of the box shares: the box's
 * instructions and its timezone. What belongs to this job goes in the message:
 * the caller's own instructions, which can name a run card or hold a check's
 * output, and the time on a shifted clock. The second job in an hour then reads the
 * instructions from the cache instead of writing them again.
 *
 * A pass without box context shares nothing, so its text stays as its caller gave it.
 */

import { buildTimezoneContext } from "../../box/config.js";
import { loadBoxInstructions } from "../box-instructions.js";
import { buildAgentTimeContext, simulatedClockNote } from "./simulated-clock.js";
import type { RunAgentOptions } from "./run.js";

export interface RunText {
  /** Text of the system prompt, after the harness's own. */
  system: string;
  /** The box's instructions within `system`; null when the harness loads them, or the run has none. */
  instructions: string | null;
  prompt: string;
}

type TextOptions = Pick<RunAgentOptions, "boxRoot" | "systemPrompt" | "keepSystemPrompt" | "prompt" | "loadBoxContext" | "systemPromptSent">;

export async function composeRunText(options: TextOptions): Promise<RunText> {
  const { boxRoot, systemPrompt, prompt } = options;
  if (options.loadBoxContext === false) {
    return { system: systemPrompt + (await buildAgentTimeContext(boxRoot)), instructions: null, prompt };
  }
  const instructions = await loadBoxInstructions(boxRoot);
  const kept = options.keepSystemPrompt === true ? systemPrompt : "";
  const system = [instructions ?? "", `${kept}${await buildTimezoneContext(boxRoot)}`.trim()].filter((part) => part !== "").join("\n\n");
  const own = kept !== "" || options.systemPromptSent === true ? "" : systemPrompt;
  const parts = [own === "" ? "" : `<instructions>\n${own}\n</instructions>`, await simulatedClockNote(boxRoot), prompt];
  return { system, instructions, prompt: parts.filter((part) => part !== "").join("\n\n") };
}
