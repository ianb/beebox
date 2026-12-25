/** The replay bench's synthetic cases, one per file in `cases/`. */

import { defineRegistry } from "../../shared/registry.js";
import type { BenchCase } from "./types.js";
import { answeredQuestion } from "./cases/answered-question.js";
import { capturedNotes } from "./cases/captured-notes.js";
import { chatLookup } from "./cases/chat-lookup.js";
import { chatReason } from "./cases/chat-reason.js";
import { chatResume } from "./cases/chat-resume.js";
import { chatSave } from "./cases/chat-save.js";
import { intake } from "./cases/intake.js";
import { intentionsHold } from "./cases/intentions-hold.js";
import { intentionsMovedOn } from "./cases/intentions-moved-on.js";
import { newMaps } from "./cases/new-maps.js";
import { putOffQuestion } from "./cases/put-off-question.js";
import { todosDue } from "./cases/todos-due.js";
import { voiceChat } from "./cases/voice-chat.js";
import { voiceMemo } from "./cases/voice-memo.js";

export const CASES = defineRegistry<BenchCase>({
  directory: "./cases",
  key: (benchCase) => benchCase.id,
  ordered: true,
  members: [chatLookup, chatSave, chatReason, chatResume, voiceChat, voiceMemo, intake, intentionsMovedOn, intentionsHold, todosDue, newMaps, putOffQuestion, answeredQuestion, capturedNotes],
});
