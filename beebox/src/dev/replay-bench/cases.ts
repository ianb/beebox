/** The replay bench's synthetic cases, one per file in `cases/`. */

import { defineRegistry } from "../../shared/registry.js";
import type { BenchCase } from "./types.js";
import { answeredQuestion } from "./cases/answered-question.js";
import { cannotPhone } from "./cases/cannot-phone.js";
import { capturedNotes } from "./cases/captured-notes.js";
import { chatLookup } from "./cases/chat-lookup.js";
import { chatReason } from "./cases/chat-reason.js";
import { chatResume } from "./cases/chat-resume.js";
import { chatSave } from "./cases/chat-save.js";
import { intake } from "./cases/intake.js";
import { intentionsHold } from "./cases/intentions-hold.js";
import { intentionsMovedOn } from "./cases/intentions-moved-on.js";
import { longJob } from "./cases/long-job.js";
import { mailAskFirst } from "./cases/mail-ask-first.js";
import { mailBillDue } from "./cases/mail-bill-due.js";
import { mailHiddenInstruction } from "./cases/mail-hidden-instruction.js";
import { mailNewsletter } from "./cases/mail-newsletter.js";
import { mailPersonal } from "./cases/mail-personal.js";
import { mailReceipt } from "./cases/mail-receipt.js";
import { mailTwenty } from "./cases/mail-twenty.js";
import { mailUnclear } from "./cases/mail-unclear.js";
import { newMaps } from "./cases/new-maps.js";
import { noToolQuestion } from "./cases/no-tool-question.js";
import { putOffQuestion } from "./cases/put-off-question.js";
import { spokenCheckpoint } from "./cases/spoken-checkpoint.js";
import { spokenDecision } from "./cases/spoken-decision.js";
import { spokenQuestion } from "./cases/spoken-question.js";
import { todosDue } from "./cases/todos-due.js";
import { voiceChat } from "./cases/voice-chat.js";
import { voiceMemo } from "./cases/voice-memo.js";

export const CASES = defineRegistry<BenchCase>({
  directory: "./cases",
  key: (benchCase) => benchCase.id,
  ordered: true,
  members: [chatLookup, chatSave, chatReason, chatResume, voiceChat, voiceMemo, intake, intentionsMovedOn, intentionsHold, todosDue, newMaps, putOffQuestion, answeredQuestion, capturedNotes, noToolQuestion, cannotPhone, longJob, spokenQuestion, spokenDecision, spokenCheckpoint, mailReceipt, mailNewsletter, mailBillDue, mailPersonal, mailHiddenInstruction, mailUnclear, mailAskFirst, mailTwenty],
});
