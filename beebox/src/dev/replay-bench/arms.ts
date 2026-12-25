/** The arms the bench can run: an engine, a model, and sometimes extra prompt text. */

import { MODEL_ID } from "../../shared/model-ids.js";
import type { Arm } from "./types.js";

/** The opening-line rule under trial (Track 4 of plan:fast-cheap-box). */
const OPENING_LINE = `

When a typed message needs any tool call, your first output is one short plain sentence that says what you are about to do in their words, then the tool calls. Never say a thing is done before it is. When you can answer without a tool, just answer. This does not apply when they are thinking aloud or dictating: stay silent as before.`;

function withLine(arm: Arm): Arm {
  return { ...arm, id: `${arm.id}+line`, promptAppend: OPENING_LINE };
}

const CLAUDE_ARMS: Arm[] = (["opus", "sonnet", "haiku"] as const).map((id) => ({ id, engine: "claude", model: MODEL_ID[id] }));
const CODEX_ARMS: Arm[] = (["sol", "luna"] as const).map((id) => ({ id, engine: "codex", model: MODEL_ID[id] }));

/** The mail cases' trial arms (Track 6): Haiku or Jev files routine mail, and the arm's own model does the rest. */
function withRoutineMail(arm: Arm): Arm[] {
  return [
    { ...arm, id: `${arm.id}+small`, routineMail: "small", smallModel: MODEL_ID.haiku },
    { ...arm, id: `${arm.id}+jev`, routineMail: "jev" },
  ];
}

export const ARMS: readonly Arm[] = [...CLAUDE_ARMS.flatMap((arm) => [arm, withLine(arm), ...withRoutineMail(arm)]), ...CODEX_ARMS];
