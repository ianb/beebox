/** The replay bench's synthetic cases, one per file in `cases/`; every job type has at least one. */

import { defineRegistry } from "../../shared/registry.js";
import type { BenchCase } from "./types.js";
import { cannotPhone } from "./cases/cannot-phone.js";
import { chatLookup } from "./cases/chat-lookup.js";
import { chatReason } from "./cases/chat-reason.js";
import { chatResume } from "./cases/chat-resume.js";
import { chatSave } from "./cases/chat-save.js";
import { intake } from "./cases/intake.js";
import { longJob } from "./cases/long-job.js";
import { noToolQuestion } from "./cases/no-tool-question.js";
import { spokenCheckpoint } from "./cases/spoken-checkpoint.js";
import { spokenDecision } from "./cases/spoken-decision.js";
import { spokenQuestion } from "./cases/spoken-question.js";
import { voiceChat } from "./cases/voice-chat.js";
import { voiceMemo } from "./cases/voice-memo.js";

export const CASES = defineRegistry<BenchCase>({
  directory: "./cases",
  key: (benchCase) => benchCase.id,
  ordered: true,
  members: [chatLookup, chatSave, chatReason, chatResume, voiceChat, voiceMemo, intake, noToolQuestion, cannotPhone, longJob, spokenQuestion, spokenDecision, spokenCheckpoint],
});
