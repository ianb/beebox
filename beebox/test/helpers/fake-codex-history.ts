/**
 * A stand-in `codex` binary that holds given threads, for code that reads
 * Codex history through the app. The app spawns it with a filtered
 * environment, so the answers are written into the script.
 */

import * as fs from "node:fs";
import * as path from "node:path";

/** `text` is the thread's first message; null, a thread no message was written to. `listed: false` leaves it out of the index. */
export interface FakeThread { id: string; updatedAt: Date; text: string | null; listed?: false }

const SERVER = `
const readline = require("node:readline");
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const reply = method === "initialize" ? { result: { userAgent: "fake" } }
    : method === "thread/list" ? { result: { data: LISTED, nextCursor: null } }
    : method === "thread/read" && THREADS[params.threadId] !== undefined ? { result: { thread: THREADS[params.threadId] } }
    : { error: { code: -32600, message: "thread not found" } };
  process.stdout.write(JSON.stringify({ id, ...reply }) + "\\n");
});
`;

/** Point `BBX_CODEX_BINARY` at the fake; returns the function that puts it back. Plugin commands succeed. */
export function installFakeCodexHistory(dir: string, threads: FakeThread[]): () => void {
  const seconds = (date: Date): number => Math.floor(date.getTime() / 1000);
  const read = Object.fromEntries(threads.map(({ id, updatedAt, text }) => [id, {
    cwd: dir, updatedAt: seconds(updatedAt),
    turns: text === null ? [] : [{ id: "turn-1", startedAt: seconds(updatedAt), items: [{ id: "item-1", type: "userMessage", content: [{ type: "text", text }] }] }],
  }]));
  const listed = threads.filter((thread) => thread.listed !== false).map(({ id, updatedAt, text }) => ({ id, preview: text ?? "", updatedAt: seconds(updatedAt) }));
  const server = path.join(dir, "fake-codex.cjs");
  fs.writeFileSync(server, `const THREADS = ${JSON.stringify(read)};\nconst LISTED = ${JSON.stringify(listed)};\n${SERVER}`);
  const binary = path.join(dir, "fake-codex");
  fs.writeFileSync(binary, `#!/bin/sh
case "$*" in
*app-server*) exec "${process.execPath}" "${server}";;
*) echo '{"installed":[],"available":[{"pluginId":"beebox-codex@beebox"}]}';;
esac
`, { mode: 0o755 });
  const previous = process.env["BBX_CODEX_BINARY"];
  process.env["BBX_CODEX_BINARY"] = binary;
  return () => {
    if (previous === undefined) delete process.env["BBX_CODEX_BINARY"];
    else process.env["BBX_CODEX_BINARY"] = previous;
  };
}
