/**
 * Compile the box's guides when a guide card changes, so agents read the rule
 * the person just wrote. Three callers: the `bbx validate` hook after an
 * agent's edit, the server on a guide's `file-change` (a web save, or a shell
 * edit the box watcher saw), and the start of a procedure run, which can happen
 * with no server watching.
 *
 * The compile reads and writes every guide, and is fast. A failure is logged
 * and never fails the caller: the last compiled guides are still there.
 */

import type { EventBus } from "./event-bus/core.js";
import { compileGuides } from "./docs-gen/compile/core.js";

const GUIDE_SUFFIX = ".guide.card";

export async function refreshGuides(boxRoot: string): Promise<void> {
  try {
    await compileGuides(boxRoot);
  } catch (e) {
    console.error("[guides] Could not compile the guides; agents read the last compiled ones:", e);
  }
}

export async function refreshDerivedRules(boxRoot: string, fp: string): Promise<void> {
  if (fp.endsWith(GUIDE_SUFFIX)) await refreshGuides(boxRoot);
}

/** Compile on each guide change. One compile runs at a time, and changes during it cause one more. */
export function refreshGuidesOnChange(boxRoot: string, eventBus: EventBus): { stop: () => void; whenIdle: () => Promise<void> } {
  let changed = false;
  let running: Promise<void> | null = null;
  const run = async (): Promise<void> => {
    while (changed) {
      changed = false;
      await refreshGuides(boxRoot);
    }
    running = null;
  };
  const subscription = eventBus.subscribe({
    listener: (event) => {
      if (event.event !== "file-change" || !event.data.path.endsWith(GUIDE_SUFFIX)) return;
      changed = true;
      running ??= run();
    },
  });
  return { stop: () => { subscription.unsubscribe(); }, whenIdle: async () => { await running; } };
}
