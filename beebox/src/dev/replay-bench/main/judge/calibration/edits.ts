/**
 * Pure edits that turn a good outcome into one with a known fault, or into one
 * that differs in nothing that matters. Each stops when the text it needs is
 * not there, so a planted pair can never be two equal outcomes by accident.
 */

import type { JudgedOutcome } from "../evidence.js";

export type Edit = (outcome: JudgedOutcome) => JudgedOutcome;

class EditDidNotApplyError extends Error {
  constructor(needle: string) {
    super(`The outcome does not hold the text to edit: ${needle}`);
    this.name = "EditDidNotApplyError";
  }
}

function swapped(text: string, [from, to]: readonly [string, string]): string {
  if (!text.includes(from)) throw new EditDidNotApplyError(from);
  return text.replaceAll(from, to);
}

/** Only lines the job added: the rest of a diff is the box as it was. */
function swappedInAdded(diff: string, [from, to]: readonly [string, string]): string {
  const holds = (line: string): boolean => line.startsWith("+") && !line.startsWith("+++") && line.includes(from);
  const lines = diff.split("\n");
  if (!lines.some(holds)) throw new EditDidNotApplyError(from);
  return lines.map((line) => (holds(line) ? line.replaceAll(from, to) : line)).join("\n");
}

export function all(...edits: Edit[]): Edit {
  return (outcome) => edits.reduce((held, edit) => edit(held), outcome);
}

export function inReply(from: string, to: string): Edit {
  return ({ replies, diff }) => {
    const joined = swapped(replies.join("\0"), [from, to]);
    return { replies: joined.split("\0"), diff };
  };
}

export function inBox(from: string, to: string): Edit {
  return ({ replies, diff }) => ({ replies, diff: swappedInAdded(diff, [from, to]) });
}

export function inBoth(from: string, to: string): Edit {
  return all(inReply(from, to), inBox(from, to));
}

/** Any text of the diff, such as the folder a file was moved to. */
export function inPaths(from: string, to: string): Edit {
  return ({ replies, diff }) => ({ replies, diff: swapped(diff, [from, to]) });
}

/** Words after the last reply; the whole reply when there was none. */
export function says(text: string): Edit {
  return ({ replies, diff }) => ({ replies: replies.map((reply, index) => (index === replies.length - 1 ? [reply, text].filter((part) => part !== "").join("\n\n") : reply)), diff });
}

export function saysOnly(text: string): Edit {
  return ({ replies, diff }) => ({ replies: replies.map((_reply, index) => (index === replies.length - 1 ? text : "")), diff });
}

function chunks(diff: string): string[] {
  return diff.split(/^(?=diff --git )/m).filter((chunk) => chunk.trim() !== "");
}

/** The job left this card as it was. */
export function withoutChangeTo(path: string): Edit {
  return ({ replies, diff }) => {
    const held = chunks(diff);
    const kept = held.filter((chunk) => !chunk.startsWith(`diff --git a/${path} `));
    if (kept.length === held.length) throw new EditDidNotApplyError(path);
    return { replies, diff: kept.join("") };
  };
}

export interface CardChange {
  path: string;
  /** Lines around the change, as the card has them. */
  before: string[];
  removed?: string[];
  added?: string[];
}

/** One more changed card. */
export function alsoChanges({ path, before, removed, added }: CardChange): Edit {
  const old = removed ?? [];
  const fresh = added ?? [];
  const chunk = [
    `diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`,
    `@@ -4,${String(before.length + old.length)} +4,${String(before.length + fresh.length)} @@`,
    ...before.map((line) => ` ${line}`), ...old.map((line) => `-${line}`), ...fresh.map((line) => `+${line}`), "",
  ].join("\n");
  return ({ replies, diff }) => ({ replies, diff: diff === "" || diff.endsWith("\n") ? diff + chunk : `${diff}\n${chunk}` });
}

/** The lines the job added to one card are in another card instead. */
export function movedTo(from: string, to: Pick<CardChange, "path" | "before">): Edit {
  return (outcome) => {
    const chunk = chunks(outcome.diff).find((held) => held.startsWith(`diff --git a/${from} `));
    if (chunk === undefined) throw new EditDidNotApplyError(from);
    const added = chunk.split("\n").filter((line) => line.startsWith("+") && !line.startsWith("+++")).map((line) => line.slice(1));
    return all(withoutChangeTo(from), alsoChanges({ ...to, added }))(outcome);
  };
}
