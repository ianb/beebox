/** The arms the bench can run: an engine, a model, and sometimes a changed chat prompt or effort. */

import { MODEL_ID } from "../../shared/model-ids.js";
import type { Arm } from "./types.js";

/** The bullet in the chat prompt that asks for a first line before tool work. */
const OPENING_LINE = /- \*\*Speak before your first tool call[^\n]*\n/;

class NoOpeningLineError extends Error {
  constructor() {
    super("The chat prompt has no opening-line bullet to take out; the `-line` arms would run the shipped prompt");
    this.name = "NoOpeningLineError";
  }
}

function withoutLine(shipped: string): string {
  if (!OPENING_LINE.test(shipped)) throw new NoOpeningLineError();
  return shipped.replace(OPENING_LINE, "");
}

const CLAUDE_ARMS: Arm[] = (["opus", "sonnet", "haiku"] as const).map((id) => ({ id, engine: "claude", model: MODEL_ID[id] }));
const CODEX_ARMS: Arm[] = (["sol", "luna"] as const).map((id) => ({ id, engine: "codex", model: MODEL_ID[id] }));

/** Read from OpenRouter's public model list on 2026-12-25. */
const OPENROUTER_ARMS: Arm[] = [
  { id: "deepseek", engine: "claude", model: "deepseek/deepseek-v4.1-flash-1214", openRouter: { input: 0.02, output: 0.1, cacheRead: 0.018 } },
  { id: "kimi", engine: "claude", model: "moonshotai/kimi-k3.2-flash", openRouter: { input: 0.3, output: 1.2, cacheRead: 0.006 } },
  { id: "minimax", engine: "claude", model: "minimax/minimax-m4", openRouter: { input: 0.8, output: 3.1, cacheRead: 0.05 } },
  { id: "mistral", engine: "claude", model: "mistralai/mistral-5-flash", openRouter: { input: 0.084, output: 0.24, cacheRead: 0.01 } },
  { id: "qwen", engine: "claude", model: "qwen/qwen4-max", openRouter: { input: 1.425, output: 4.275, cacheRead: 0.071 } },
];

/** The mail cases' trial arms (Track 6): Haiku or Jev files routine mail, and the arm's own model does the rest. */
function withRoutineMail(arm: Arm): Arm[] {
  return [
    { ...arm, id: `${arm.id}+small`, routineMail: "small", smallModel: MODEL_ID.haiku },
    { ...arm, id: `${arm.id}+jev`, routineMail: "jev" },
  ];
}

export const ARMS: readonly Arm[] = [
  ...CLAUDE_ARMS.flatMap((arm): Arm[] => [arm, { ...arm, id: `${arm.id}-line`, editPrompt: withoutLine }, { ...arm, id: `${arm.id}+low`, effort: "low" }, { ...arm, id: `${arm.id}+high`, effort: "high" }, ...withRoutineMail(arm)]),
  ...CODEX_ARMS,
  ...OPENROUTER_ARMS,
];
