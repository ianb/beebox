/** The replay bench's synthetic cases, one per file in `cases/`: one per job type, and several for mail. */

import { defineRegistry } from "../../shared/registry.js";
import type { BenchCase } from "./types.js";
import { chatLookup } from "./cases/chat-lookup.js";
import { chatReason } from "./cases/chat-reason.js";
import { chatResume } from "./cases/chat-resume.js";
import { chatSave } from "./cases/chat-save.js";
import { intake } from "./cases/intake.js";
import { mailAskFirst } from "./cases/mail-ask-first.js";
import { mailBillDue } from "./cases/mail-bill-due.js";
import { mailHiddenInstruction } from "./cases/mail-hidden-instruction.js";
import { mailNewsletter } from "./cases/mail-newsletter.js";
import { mailPersonal } from "./cases/mail-personal.js";
import { mailReceipt } from "./cases/mail-receipt.js";
import { mailTwenty } from "./cases/mail-twenty.js";
import { mailUnclear } from "./cases/mail-unclear.js";
import { voiceChat } from "./cases/voice-chat.js";
import { voiceMemo } from "./cases/voice-memo.js";

export const CASES = defineRegistry<BenchCase>({
  directory: "./cases",
  key: (benchCase) => benchCase.id,
  ordered: true,
  members: [chatLookup, chatSave, chatReason, chatResume, voiceChat, voiceMemo, intake, mailReceipt, mailNewsletter, mailBillDue, mailPersonal, mailHiddenInstruction, mailUnclear, mailAskFirst, mailTwenty],
});
