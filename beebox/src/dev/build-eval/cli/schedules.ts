/**
 * Which schedule cards the build added, and how a step ticks each one. A card
 * whose `runs:` holds `bbx source run` reads a source; every other added
 * card is a watch. A card with `at:` runs once, when box time reaches it.
 */

import { parse as parseYaml } from "yaml";
import { assertNever } from "../../../shared/invariant.js";
import { isRecord } from "../../../shared/is-record.js";
import type { TickSelection } from "../scenario.js";

export interface ScheduleCardText {
  /** The file name without `.scheduled-script.card`. */
  name: string;
  text: string;
}

export interface AddedSchedule {
  name: string;
  group: "sources" | "watches";
  oneTime: boolean;
}

export const SCHEDULE_SUFFIX = ".scheduled-script.card";

/** The frontmatter fields of a card, or an empty record when it has none or it does not parse. */
export function frontmatter(text: string): Record<string, unknown> {
  const match = /^---\r?\n([\S\s]*?)\r?\n---/.exec(text);
  if (match?.[1] === undefined) return {};
  let parsed: unknown;
  try {
    parsed = parseYaml(match[1]);
  } catch (_e) {
    return {}; // a card the builder broke: it has no `runs:`, so it is a watch; its tick reports the parse error
  }
  return isRecord(parsed) ? parsed : {};
}

/** The cards in `after` that are not in `before`, classified, in name order. */
export function classifyAddedSchedules({ before, after }: { before: ReadonlySet<string>; after: ScheduleCardText[] }): AddedSchedule[] {
  return after
    .filter((card) => !before.has(card.name))
    .map((card): AddedSchedule => {
      const fields = frontmatter(card.text);
      const runs = typeof fields["runs"] === "string" ? fields["runs"] : "";
      return {
        name: card.name,
        group: /\bbbx\s+source\s+run\b/.test(runs) ? "sources" : "watches",
        oneTime: fields["at"] !== undefined,
      };
    })
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The cards a step ticks, in order: sources first, then watches, each in name order. */
export function schedulesToTick(added: AddedSchedule[], selection: TickSelection): AddedSchedule[] {
  const sources = added.filter((card) => card.group === "sources");
  const watches = added.filter((card) => card.group === "watches");
  switch (selection) {
    case "sources":
      return sources;
    case "watches":
      return watches;
    case "all":
      return [...sources, ...watches];
    default:
      return assertNever(selection);
  }
}
