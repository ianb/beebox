/**
 * Fetch and import recorded cases, from `beebox/`:
 *
 *     pnpm exec tsx src/dev/replay-bench/recorded/cli.ts fetch <box>…
 *     pnpm exec tsx src/dev/replay-bench/recorded/cli.ts import <box>…
 *
 * Both write to `~/src/replay-data/` and print counts only.
 */

import * as os from "node:os";
import * as path from "node:path";
import { fetchBox } from "./fetch/core.js";
import { importBox } from "./import/core.js";

class UsageError extends Error {
  constructor() {
    super("usage: cli.ts fetch|import <box>…");
    this.name = "UsageError";
  }
}

const COMMANDS = new Map<string, (box: string, options: { dataDir: string }) => Promise<unknown>>([["fetch", fetchBox], ["import", importBox]]);

const dataDir = path.join(os.homedir(), "src/replay-data");
const [name = "", ...boxes] = process.argv.slice(2);
const command = COMMANDS.get(name);
if (command === undefined || boxes.length === 0) throw new UsageError();
for (const box of boxes) console.log(JSON.stringify(await command(box, { dataDir }), null, 2));
