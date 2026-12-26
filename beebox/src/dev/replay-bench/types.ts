/**
 * The replay bench's shared shapes: a case, an arm, and the record of one run.
 * `RunRecord` is also the row format the report and the page read.
 */

import type { AgentEngine } from "../../shared/agent-models.js";
import type { CallTokens } from "../../shared/model-prices.js";

export const JOB_TYPES = ["chat-lookup", "chat-save", "chat-reason", "chat-resume", "voice-chat", "voice-memo", "intake", "background"] as const;
export type JobType = (typeof JOB_TYPES)[number];

/** Jobs that run with nobody in a chat: no words to wait for, and no chat prompt. */
export function isUnattended(jobType: JobType): boolean {
  return jobType === "intake" || jobType === "background";
}

/** One engine, model and named variant a case runs on. */
export interface Arm {
  /** Stable name used on the command line and in reports, such as `opus` or `haiku-line`. */
  id: string;
  engine: AgentEngine;
  model: string;
  /** Changes the chat system prompt, to try a wording before it ships or to run without one that did. */
  editPrompt?: (shipped: string) => string;
  /** How much the model thinks. Claude only; absent means what a box's chat uses. */
  effort?: "low" | "medium" | "high";
  /** Mail cases only: the box's `routineMail` setting. Absent is the path without it. */
  routineMail?: "small" | "jev";
  /**
   * Set for a model that runs through OpenRouter, on Claude Code: its list price
   * in dollars per million tokens. OpenRouter bills these calls for real.
   */
  openRouter?: { input: number; output: number; cacheRead: number };
  /** The box's small model. Absent means `model` does the small passes too. */
  smallModel?: string;
}

/** What a check sees: the box after the job, and what the person was shown. */
export interface Outcome {
  boxRoot: string;
  /** The commit the box was at before the job. */
  baseCommit: string;
  /** Every visible reply text, one string per turn, in order. */
  replies: string[];
}

export interface CheckResult {
  name: string;
  pass: boolean;
  /** A failed critical check disqualifies the arm for this job type. */
  critical: boolean;
  detail: string;
}

export interface Check {
  name: string;
  critical: boolean;
  run: (outcome: Outcome) => Promise<{ pass: boolean; detail: string }>;
}

export interface BenchCase {
  id: string;
  jobType: JobType;
  /** One plain sentence a reader of the page sees. */
  title: string;
  origin: "synthetic" | "recorded";
  /** Box time for the job, ISO with offset. */
  at: string;
  /** The conversation before the job, replayed as text. */
  history: { from: "person" | "box"; text: string }[];
  /** The messages sent, in order, as the chat page would wrap them. Empty for an unattended job. */
  messages: string[];
  /** Intake only: `bbx triage` over staged files, or the mail steps of `bbx wakeup`. */
  intakePath?: "triage" | "wakeup";
  /** Files laid over the base box before the job, by box-relative path. */
  files: Record<string, string>;
  /** Set for every `background` case and for no other. */
  background?: {
    /** The shipped procedure to run; null runs the box's waiting jobs through the reactor. */
    procedure: string | null;
    /** What the procedure's last run saw, laid over the base box and committed before `files`. */
    filesAtLastRun?: Record<string, string>;
    /** Records that last run in the procedure's own state. */
    settle?: (boxRoot: string) => Promise<void>;
  };
  /** What the person's page sent beside the words, and the box directory the chat works in ("" for the whole box). */
  send?: { channel: string | null; openCard: string | null; prose: string | null; contextDir: string };
  /** True when the right answer is silence; its times are left out of the summary. */
  silenceExpected: boolean;
  /** Evidence the original job had that this case could not recover. */
  missingEvidence: string[];
  checks: Check[];
}

/** Milliseconds from the send. Null when it never happened. */
export interface TurnTimes {
  firstVisibleMs: number | null;
  /** First visible text that no tool call follows. */
  answerMs: number | null;
  /** The result arrived and the box was settled. */
  settledMs: number | null;
}

export interface RunTurn extends TurnTimes {
  message: string;
  reply: string;
  /** Null when the engine reports a turn's total and not its calls (Codex). */
  modelCalls: number | null;
  tools: string[];
}

export interface RunRecord {
  runId: string;
  startedAt: string;
  caseId: string;
  caseTitle: string;
  jobType: JobType;
  origin: BenchCase["origin"];
  armId: string;
  engine: Arm["engine"];
  model: string;
  /** False when runs overlapped or the machine was busy; such a run never enters a time summary. */
  timed: boolean;
  silenceExpected: boolean;
  /** What was said in the chat before the job, as the case gives it. */
  history: BenchCase["history"];
  /** One minute average when the run started. */
  loadAverage: number;
  turns: RunTurn[];
  tokens: CallTokens;
  /** List-price estimate over every call, subagents included; null when any call had no price. */
  costUsd: number | null;
  /** `git diff` of the box from before the job, cut to a readable length. */
  diff: string;
  checks: CheckResult[];
  /** Set when the run itself failed; its checks are then empty. */
  error: string | null;
}
