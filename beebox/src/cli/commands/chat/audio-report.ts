/**
 * Report-back for `bbx chat retranscribe` / `bbx chat ask-about-audio`
 * (retranscription-in-chat plan, Track 2): after a successful HQ pass or
 * analysis, POST a small payload to `POST /api/chat/audio-review` so a
 * connected chat tab can overlay the result on the original message.
 *
 * Split into a pure build step (this module's `buildRetranscriptionReport`/
 * `buildConsultedReport`, unit-testable without a network) and a best-effort
 * POST (`postAudioReviewReport`) — both `--file` runs and old tabs that never
 * echoed an id skip silently by construction (the build functions return
 * `null`); a failed/unreachable POST warns once but never fails the command.
 */

import { loopbackHeaders } from "../../lib/loopback-headers.js";

export interface RetranscriptionReport {
  kind: "retranscription";
  sessionId: string;
  messageId: string;
  newText: string;
  service?: string;
  diarized: boolean;
  recordedAt?: string;
}

export interface ConsultedReport {
  kind: "consulted";
  sessionId: string;
  messageId: string;
  command: "ask-about-audio";
  /** The question asked about the recording — surfaces in the badge popover. */
  question: string;
}

export type AudioReviewReport = RetranscriptionReport | ConsultedReport;

/**
 * Build the `chat-retranscription` report body, or `null` when it can't be
 * addressed — `sessionId`/`messageId` are null for a `--file` run or an old
 * browser tab that answered without echoing them (fail-open to today's
 * behavior: no report, not a broken command). Also `null` when the new text and
 * the realtime transcript are in different scripts: one of them is garbled, so
 * the chat keeps the words it has and the footer tells the agent to check.
 */
export function buildRetranscriptionReport(opts: {
  sessionId: string | null;
  messageId: string | null;
  newText: string;
  service: string | undefined;
  diarized: boolean;
  recordedAt: string | null;
  realtimeTranscript: string | null;
}): RetranscriptionReport | null {
  const { sessionId, messageId, newText, service, diarized, recordedAt, realtimeTranscript } = opts;
  if (sessionId === null || messageId === null) return null;
  if (realtimeTranscript !== null && scriptsDisagree(newText, realtimeTranscript)) return null;
  return {
    kind: "retranscription",
    sessionId,
    messageId,
    newText,
    diarized,
    ...(service !== undefined ? { service } : {}),
    ...(recordedAt !== null ? { recordedAt } : {}),
  };
}

/** Labels that `--diarize` adds; they are not speech. */
const SPEAKER_LABEL = /^(?:Speaker \d+[A-Z]?|unknown):/gmu;
const LETTERS = /\p{L}/gu;
/** The scripts speech comes back in. Han and kana are one entry, because Japanese mixes them. */
const SCRIPTS = [
  /\p{Script=Latin}/gu,
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu,
  /\p{Script=Hangul}/gu,
  /\p{Script=Cyrillic}/gu,
  /\p{Script=Greek}/gu,
  /\p{Script=Arabic}/gu,
  /\p{Script=Hebrew}/gu,
  /\p{Script=Devanagari}/gu,
  /\p{Script=Bengali}/gu,
  /\p{Script=Tamil}/gu,
  /\p{Script=Thai}/gu,
];
/** A few words of another script can be a quoted name; a third of the letters is not. */
const MOSTLY = 1 / 3;

/** The share of a text's letters in `script`, or null when the text has no letters. */
function scriptShare(text: string, script: RegExp): number | null {
  const letters = text.match(LETTERS)?.length ?? 0;
  return letters === 0 ? null : (text.match(script)?.length ?? 0) / letters;
}

/**
 * Whether two transcripts are written in different scripts. The two are of
 * one recording, so one of them was decoded as a language nobody spoke. Which
 * one cannot be told from here: a person may speak several languages.
 */
function scriptsDisagree(a: string, b: string): boolean {
  const [speechA, speechB] = [a.replace(SPEAKER_LABEL, ""), b.replace(SPEAKER_LABEL, "")];
  return SCRIPTS.some((script) => {
    const [first, second] = [scriptShare(speechA, script), scriptShare(speechB, script)];
    return first !== null && second !== null && Math.abs(first - second) >= MOSTLY;
  });
}

/**
 * The footer `bbx chat retranscribe` prints under the new text: what produced
 * it and the realtime transcript it replaces. `service` is the resolved name
 * from the result (the box default is never left unnamed); `language` is the
 * language the service detected, omitted when it reports none, so a reader
 * can see that a garbled result decoded the audio as another language. A
 * `warning:` line comes first when the two transcripts are in different scripts.
 */
export function retranscriptionFooter(opts: {
  service: string | undefined;
  language: string;
  diarized: boolean;
  sidecarPath: string | null;
  recordedAt: string | null;
  realtimeTranscript: string | null;
  newText: string;
}): string[] {
  const language = opts.language.trim();
  const garbled = opts.realtimeTranscript !== null && scriptsDisagree(opts.newText, opts.realtimeTranscript);
  return [
    "--",
    ...(garbled ? ["warning: this text and the realtime transcript below are in different scripts, so one of them is garbled. The chat still shows the realtime words. Do not take this one as the correction without a check: run again with another --service, or ask the person."] : []),
    `service: ${opts.service ?? "(box default)"}`,
    ...(language === "" || language === "unknown" ? [] : [`language: ${language}`]),
    ...(opts.diarized ? ["diarized: true"] : []),
    ...(opts.sidecarPath === null ? [] : [`word-timestamps: ${opts.sidecarPath}`]),
    ...(opts.recordedAt === null ? [] : [`recorded-at: ${opts.recordedAt}`]),
    ...(opts.realtimeTranscript === null ? [] : [`realtime-transcript: ${opts.realtimeTranscript}`]),
  ];
}

/** Build the `chat-audio-consulted` report body, or `null` for the same reasons as {@link buildRetranscriptionReport}. */
export function buildConsultedReport(opts: {
  sessionId: string | null;
  messageId: string | null;
  question: string;
}): ConsultedReport | null {
  const { sessionId, messageId, question } = opts;
  if (sessionId === null || messageId === null) return null;
  return { kind: "consulted", sessionId, messageId, command: "ask-about-audio", question };
}

/**
 * POST a report to `/api/chat/audio-review`, best-effort. Never throws —
 * an unreachable server or a rejected body logs one `console.warn` line and
 * returns; the caller's own stdout/exit code stay unaffected (principle #4:
 * the agent's own reading of the result is primary and must not break with
 * the UI).
 */
export async function postAudioReviewReport(report: AudioReviewReport): Promise<void> {
  const serverUrl = process.env.BBX_SERVER_URL;
  const boxName = process.env.BBX_BOX_NAME;
  if (!serverUrl || !boxName) {
    console.warn("bbx chat audio-review report skipped: BBX_SERVER_URL/BBX_BOX_NAME not set");
    return;
  }
  const url = `${serverUrl.replace(/\/+$/, "")}/${boxName}/api/chat/audio-review`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: loopbackHeaders(),
      body: JSON.stringify(report),
    });
    if (!res.ok) {
      console.warn(`bbx chat audio-review report failed: HTTP ${res.status}`);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`bbx chat audio-review report failed: ${msg}`);
  }
}
