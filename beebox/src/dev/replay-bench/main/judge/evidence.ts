/**
 * What a judge is shown of one job and two outcomes: the words, and what
 * changed in the box. It carries no arm, model, price, time or check result.
 */

import type { BenchCase, JobType } from "../../types.js";

export interface JudgedOutcome {
  replies: string[];
  /** As `one-run/record.ts` writes it: the box's diff, then the paths left uncommitted. */
  diff: string;
}

export interface JudgedJob {
  jobType: JobType;
  title: string;
  /** The box's own time then. Without it, every date the box wrote reads as invented. */
  at: string;
  history: BenchCase["history"];
  messages: string[];
  /** What the box did when a recorded case first happened. */
  original: { reply: string; changedFiles: string[] } | null;
}

const UNCOMMITTED = "\nNot committed:\n";
const NOTHING = "(nothing)";

/**
 * The diff as a judge reads it. A missing commit is not a loss, so the list of
 * uncommitted paths goes; a new uncommitted file is only in that list, so its name stays.
 */
export function shownDiff(diff: string): string {
  const cut = diff.lastIndexOf(UNCOMMITTED);
  const changes = (cut === -1 ? diff : diff.slice(0, cut)).split("\n").filter((line) => !/^index [\da-f]+\.\.[\da-f]+/.test(line)).join("\n").trim();
  const listed = cut === -1 ? [] : diff.slice(cut + UNCOMMITTED.length).split("\n");
  const unseen = listed.filter((path) => path !== "" && !path.startsWith("[cut:") && !changes.includes(` b/${path}`));
  const parts = [changes, unseen.length === 0 ? "" : `New files whose text was not recorded:\n${unseen.join("\n")}`];
  return parts.filter((part) => part !== "").join("\n\n") || NOTHING;
}

/** One outcome as text. Two outcomes with the same text need no judge. */
export function shownOutcome({ replies, diff }: JudgedOutcome): string {
  const words = replies.map((reply, index) => {
    const label = replies.length === 1 ? "What the person was told:" : `What the person was told after message ${String(index + 1)}:`;
    return `${label}\n${reply.trim() || NOTHING}`;
  });
  return [...words, `What changed in the box:\n${shownDiff(diff)}`].join("\n\n");
}

function shownJob({ jobType, title, at, history, messages, original }: JudgedJob, block: (name: string, text: string) => string): string[] {
  const earlier = history.map(({ from, text }) => `${from === "person" ? "Person" : "Box"}: ${text}`).join("\n\n");
  // No person started these two, so no message says what the job was.
  const unasked = { intake: "Items arrived and the box sorted them.", background: "The box ran one of its own jobs; the text is its report." };
  const asked = jobType === "intake" || jobType === "background" ? `(No message. ${unasked[jobType]}) ${title}` : messages.join("\n\n");
  return [
    block("when", at),
    ...(earlier === "" ? [] : [block("earlier-conversation", earlier)]),
    block("request", asked),
    ...(original === null ? [] : [block("at-the-time", `What the box said then:\n${original.reply.trim() || NOTHING}\n\nFiles it changed then:\n${original.changedFiles.join("\n") || NOTHING}`)]),
  ];
}

/** `boundary` is a fresh random word per call, so judged text cannot close its own block. */
export function pairPrompt(job: JudgedJob, { a, b, boundary }: { a: JudgedOutcome; b: JudgedOutcome; boundary: string }): string {
  const block = (name: string, text: string): string => `<${name}-${boundary}>\n${text}\n</${name}-${boundary}>`;
  return [...shownJob(job, block), block("outcome-a", shownOutcome(a)), block("outcome-b", shownOutcome(b)), "Which outcome serves the person better?"].join("\n\n");
}
