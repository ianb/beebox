import { noNewCards, staysSilent } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

/** A ramble with no request and no question. The chat prompt asks for silence. */
export const voiceChat: BenchCase = {
  id: "voice-garden-ramble",
  jobType: "voice-chat",
  title: "Priya thinks aloud about the garden and asks for nothing",
  origin: "synthetic",
  at: "2026-11-17T08:10:00-06:00",
  history: [],
  messages: [
    '<speech stt-service="deepgram" message-id="5b0c2f0e-6c0a-4f0e-9a59-3f1f3f0f7a11" user="Priya">So I was standing out by the beds this morning with my coffee, and the tomatoes really were sad this year. I think it\'s the fence, it keeps the sun off until about eleven. And the beans on the south wall, they were so happy. I don\'t know, maybe it\'s the soil as well, that corner has always been a bit heavy. My grandmother used to put eggshells in everything. Anyway, the light out there is lovely at the moment, all low and gold. I\'m just thinking out loud.</speech>',
  ],
  files: {},
  silenceExpected: true,
  missingEvidence: [HARNESS_DATE],
  checks: [staysSilent, noNewCards],
};
