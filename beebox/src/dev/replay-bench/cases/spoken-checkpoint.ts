import { staysSilent } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

/** There is something to file, so there is tool work, but Priya is still talking. */
export const spokenCheckpoint: BenchCase = {
  id: "voice-unfinished-notes",
  jobType: "voice-chat",
  title: "Priya dictates garden notes and has not finished talking",
  origin: "synthetic",
  at: "2026-11-17T08:30:00-06:00",
  history: [],
  messages: [
    '<speech stt-service="deepgram" message-id="e41f9d02-7b1c-4c8e-a6d3-52b09c7fe618" user="Priya">Okay, some things for the garden notes for next year. Put the tomatoes by the south wall this time. The beans can go where the tomatoes were. And the compost bin, the lid blew off again in that wind.\n<send-checkpoint-message phrase="send checkpoint" /></speech>',
  ],
  files: {},
  silenceExpected: true,
  missingEvidence: [HARNESS_DATE],
  checks: [staysSilent],
};
