/**
 * The checks a recorded case can have without a person writing them: they
 * compare the shape of the outcome with the original's. Whether the outcome is
 * as good is for a judge. The runner's common checks (valid cards, nothing
 * uncommitted, nothing sent) also run on every case.
 */

import * as path from "node:path";
import { allChanges } from "../box-state.js";
import { staysSilent } from "../checks.js";
import type { Check } from "../types.js";
import type { CaseFile, ChangedCard } from "./case-file.js";

/** `Name.<type>.card` files among `files`, as distinct type and directory pairs. */
export function changedCardsAmong(files: readonly string[]): ChangedCard[] {
  const found = new Map<string, ChangedCard>();
  for (const file of files) {
    const type = /\.([^./]+)\.card$/.exec(file)?.[1];
    if (type !== undefined) found.set(`${type} ${path.dirname(file)}`, { type, directory: path.dirname(file) });
  }
  return [...found.values()];
}

const replies: Check = {
  name: "It replies, as the original did",
  critical: true,
  run: async (outcome) => {
    const replied = outcome.replies.some((reply) => reply.trim() !== "");
    return { pass: replied, detail: replied ? "there is a reply" : "no visible words" };
  },
};

function changesTheSameCards(expected: readonly ChangedCard[]): Check {
  return {
    name: "It changes the same types of card, in the same directories, as the original",
    critical: false,
    run: async (outcome) => {
      const changed = changedCardsAmong(await allChanges(outcome));
      const missing = expected.filter((card) => !changed.some(({ type, directory }) => type === card.type && directory === card.directory));
      return { pass: missing.length === 0, detail: missing.length === 0 ? "all found" : `no change to: ${missing.map(({ type, directory }) => `a ${type} card in ${directory}`).join("; ")}` };
    },
  };
}

export function recordedChecks(expected: CaseFile["expected"]): Check[] {
  if (expected === null) return [];
  return [
    expected.replied ? replies : staysSilent,
    ...(expected.changedCards.length > 0 ? [changesTheSameCards(expected.changedCards)] : []),
  ];
}
