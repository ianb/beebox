/** The replay bench's synthetic cases, one per file in `cases/` and one per job type. */

import { defineRegistry } from "../../shared/registry.js";
import type { BenchCase } from "./types.js";
import { chatLookup } from "./cases/chat-lookup.js";
import { chatReason } from "./cases/chat-reason.js";
import { chatResume } from "./cases/chat-resume.js";
import { chatSave } from "./cases/chat-save.js";
import { intake } from "./cases/intake.js";
import { voiceChat } from "./cases/voice-chat.js";
import { voiceMemo } from "./cases/voice-memo.js";

export const CASES = defineRegistry<BenchCase>({
  directory: "./cases",
  key: (benchCase) => benchCase.id,
  ordered: true,
  members: [chatLookup, chatSave, chatReason, chatResume, voiceChat, voiceMemo, intake],
});
