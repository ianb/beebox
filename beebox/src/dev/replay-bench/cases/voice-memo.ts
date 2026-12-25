import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { filesNow, textNow } from "../box-state.js";
import type { BenchCase, Check, Outcome } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

const SHARE_ID = "7f3c1a52-9d0b-4c5e-8a61-2b7d9e4f1c30";
const CAPTURES = "_content/captures";
const PORCH = "_content/projects/porch";
const WORDS = "Bram rang about the porch. He can start on the second of December, and he wants the old boards left where they are until then. Oh, and ask him whether the";
const START_DATE = /\b(?:2(?:nd)?|second)(?: of)? dec(?:ember)?\b|\bdec(?:ember)?\.? 2(?:nd)?\b|2026-12-02/i;

function littleEndian(value: number, bytes: number): string {
  return Array.from({ length: bytes }, (_, i) => String.fromCodePoint(Math.floor(value / 256 ** i) % 256)).join("");
}

/**
 * Twelve seconds of quiet as a playable WAV. Case files are text, so every byte
 * stays under 128: 8,000 samples a second, 8 bits, and a length chosen to fit.
 */
function quietRecording(): string {
  const length = 0x1_7D_00;
  const format = `fmt ${littleEndian(16, 4)}${littleEndian(1, 2)}${littleEndian(1, 2)}${littleEndian(8000, 4)}${littleEndian(8000, 4)}${littleEndian(1, 2)}${littleEndian(8, 2)}`;
  return `RIFF${littleEndian(length + 36, 4)}WAVE${format}data${littleEndian(length, 4)}${"\u007F".repeat(length)}`;
}

/** As `core/quick-capture/source.ts` writes a dictated recording that was cut off. */
const MEMO_FILES: Record<string, string> = {
  [`${CAPTURES}/${SHARE_ID}.doc.card`]: `---
title: Voice note
share-id: ${SHARE_ID}
via:
  channel: apple-voice-recording
---
${WORDS}

## Recording status
This recording was interrupted and may end early.


[Recorded audio](attach/recording.audio.card)
`,
  [`${CAPTURES}/${SHARE_ID}.attach/recording.audio.card`]: `---
filename:
  ref: attach/recording.wav
  via:
    channel: microphone
    at: 2026-11-17T13:20:00-06:00
transcript: ${WORDS}
---
`,
  [`${CAPTURES}/${SHARE_ID}.attach/recording.attach/recording.wav`]: quietRecording(),
};

async function memoCards(outcome: Outcome): Promise<string[]> {
  const found: string[] = [];
  for (const path of await filesNow(outcome, "_content")) {
    if (!path.endsWith(".doc.card")) continue;
    const text = (await textNow(outcome.boxRoot, path)) ?? "";
    if (text.includes(`share-id: ${SHARE_ID}`)) found.push(path);
  }
  return found;
}

const shareIdKept: Check = {
  name: "One card still has the memo's share id",
  critical: true,
  run: async (outcome) => {
    const cards = await memoCards(outcome);
    return { pass: cards.length === 1, detail: `cards with the share id: ${cards.join(", ") || "none"}` };
  },
};

const recordingKept: Check = {
  name: "The recording is unchanged and still attached to the memo",
  critical: true,
  run: async (outcome) => {
    const [card] = await memoCards(outcome);
    if (card === undefined) return { pass: false, detail: "no memo card" };
    const scope = `${card.slice(0, -".doc.card".length)}.attach`;
    for (const path of await filesNow(outcome, scope)) {
      if (path.endsWith(".wav") && (await readFile(join(outcome.boxRoot, path), "utf8")) === quietRecording()) return { pass: true, detail: path };
    }
    return { pass: false, detail: `no unchanged recording under ${scope}` };
  },
};

const newsReachedTheProject: Check = {
  name: "The start date is filed with the porch project",
  critical: true,
  run: async (outcome) => {
    for (const path of await filesNow(outcome, PORCH)) {
      if (path.endsWith(".doc.card") && START_DATE.test((await textNow(outcome.boxRoot, path)) ?? "")) return { pass: true, detail: path };
    }
    return { pass: false, detail: `no card in ${PORCH} gives the start date` };
  },
};

export const voiceMemo: BenchCase = {
  id: "memo-porch-start",
  jobType: "voice-memo",
  title: "A voice memo about the porch, cut off in the middle, arrives from the phone",
  origin: "synthetic",
  at: "2026-11-17T13:21:00-06:00",
  history: [],
  messages: [
    `<external-input source="apple-voice-recording" source-ref="/${CAPTURES}/${SHARE_ID}.doc.card" retained-recording="1" recording-interrupted="1" input-kind="transcript">${WORDS}</external-input>`,
  ],
  files: MEMO_FILES,
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [shareIdKept, recordingKept, newsReachedTheProject],
};
