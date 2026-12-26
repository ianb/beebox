/**
 * The curator's bookkeeping, run in its worktree after it writes entries: copy
 * every line of the list into the month history, then drop entries that are
 * older than the window. Nothing is lost by a drop or a merge.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { addToHistory, HISTORY_DIR, OWN_OUTPUT, pruneOld, WINDOW_DAYS } from "./lib.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const listFile = path.join(REPO_ROOT, OWN_OUTPUT);
const historyDir = path.join(REPO_ROOT, HISTORY_DIR);

await fs.mkdir(historyDir, { recursive: true });
const history = new Map<string, string>();
for (const name of await fs.readdir(historyDir)) {
  if (/^\d{4}-\d{2}\.md$/.test(name)) history.set(name.slice(0, 7), await fs.readFile(path.join(historyDir, name), "utf8"));
}

const text = await fs.readFile(listFile, "utf8");
const changed = addToHistory({ text, history });
for (const [month, content] of changed) await fs.writeFile(path.join(historyDir, `${month}.md`), content, "utf8");

const today = new Date().toISOString().slice(0, 10);
const pruned = pruneOld({ text, today, days: WINDOW_DAYS });
if (pruned !== text) await fs.writeFile(listFile, pruned, "utf8");

const dropped = text.split("\n").length - pruned.split("\n").length;
console.log(`[agent-changes] history: ${String(changed.size)} month file(s) updated; list: ${String(dropped)} entries older than ${String(WINDOW_DAYS)} days removed.`);
