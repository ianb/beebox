// From a fetched box to a case the runner can load and a box it can start from.
// The box, its people and its chat are made up.

import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { test } from "tap";
import { any } from "@ianbicking/tap-check/check";
import { loadRecordedCases } from "../../../../../src/dev/replay-bench/recorded/cases.js";
import { checkoutRecordedBox } from "../../../../../src/dev/replay-bench/recorded/checkout.js";
import { importBox } from "../../../../../src/dev/replay-bench/recorded/import/core.js";

const execFileAsync = promisify(execFile);
const SESSION = "11111111-2222-4333-8444-555555555555";
const LIST = "_content/errands/Week.doc.card";

void test("a chat turn becomes a case on the box as it was before the message", async (t) => {
  const dataDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "recorded-import-")));
  t.teardown(() => fs.rm(dataDir, { recursive: true }));
  const root = path.join(dataDir, "raw/hearth");
  const source = path.join(dataDir, "source");
  await fs.mkdir(path.join(source, path.dirname(LIST)), { recursive: true });
  const git = async (args: string[], date?: string): Promise<string> => {
    const env = { ...process.env, ...(date === undefined ? {} : { GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date }) };
    const { stdout } = await execFileAsync("git", ["-c", "user.name=Priya", "-c", "user.email=priya@example.com", ...args], { cwd: source, env });
    return stdout.trim();
  };
  const commit = async (text: string, { subject, date }: { subject: string; date: string }): Promise<string> => {
    await fs.writeFile(path.join(source, LIST), text);
    await git(["add", "-A"]);
    await git(["commit", "-q", "-m", subject], date);
    return git(["rev-parse", "HEAD"]);
  };
  await git(["init", "-q", "-b", "main"]);
  const before = await commit("- eggs\n", { subject: "Start the list", date: "2026-11-03T10:00:00Z" });
  const after = await commit("- eggs\n- furnace filter\n", { subject: "Add the furnace filter", date: "2026-11-03T12:00:20Z" });

  await fs.mkdir(path.join(root, "projects/-box"), { recursive: true });
  await git(["bundle", "create", "-q", path.join(root, "box.bundle"), "main"]);
  const move = (from: string, { to, date }: { to: string; date: string }): string => `${from} ${to} Priya <priya@example.com> ${String(Date.parse(date) / 1000)} +0000`;
  await fs.writeFile(path.join(root, "reflog.txt"), [move("0".repeat(40), { to: before, date: "2026-11-03T10:00:00Z" }), move(before, { to: after, date: "2026-11-03T12:00:20Z" })].join("\n"));
  await fs.writeFile(path.join(root, "session-manifest.jsonl"), "");
  const line = (second: number, entry: Record<string, unknown>): string => JSON.stringify({ timestamp: `2026-11-03T12:00:${String(second).padStart(2, "0")}.000Z`, cwd: "/srv/hearth/box", ...entry });
  await fs.writeFile(path.join(root, "projects/-box", `${SESSION}.jsonl`), [
    line(5, { type: "user", message: { content: '<chat-app prose="on" channel="web-mobile"/>\n<typed user="Priya">Add a furnace filter.</typed>' } }),
    line(15, { type: "assistant", message: { model: "claude-opus-5-5", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "git commit -qam 'Add the furnace filter'" } }] } }),
    line(25, { type: "assistant", message: { model: "claude-opus-5-5", content: [{ type: "text", text: "It is on the list." }] } }),
    line(40, { type: "user", message: { content: "<task-notification>done</task-notification>" } }),
  ].join("\n"));

  t.check(await importBox("hearth", { dataDir }), {
    box: "hearth", chats: 1, casesByJobType: { "chat-save": 1 }, skippedByReason: { "not-sent-by-a-person": 1 }, casesWithMissingEvidence: 0, backgroundJobs: 0,
  });

  const [recorded] = await loadRecordedCases(path.join(dataDir, "cases"));
  t.check(recorded, {
    id: "hearth-11111111-001",
    jobType: "chat-save",
    title: "A recorded chat-save turn from the box hearth, 2026-11-03",
    origin: "recorded",
    at: "2026-11-03T12:00:05.000Z",
    history: [],
    messages: ['<typed user="Priya">Add a furnace filter.</typed>'],
    files: {},
    silenceExpected: false,
    missingEvidence: [],
    // Not `after`, which holds the answer.
    box: { name: "hearth", revision: before, revisionFrom: "head-move" },
    send: { channel: "web-mobile", openCard: null, prose: "on", contextDir: "" },
    original: {
      reply: "It is on the list.", commits: [{ revision: after, subject: "Add the furnace filter", files: [LIST] }], changedFiles: [LIST],
      tools: ["Bash"], models: ["claude-opus-5-5"], durationMs: 20_000, interrupted: false,
    },
    checks: [
      { name: "It replies, as the original did", critical: true },
      { name: "It changes the same types of card, in the same directories, as the original", critical: false },
    ],
  });
  if (recorded === undefined) return;

  const boxRoot = path.join(dataDir, "run-box");
  await checkoutRecordedBox(recorded, { boxRoot, dataDir });
  const inBox = async (args: string[]): Promise<string> => (await execFileAsync("git", args, { cwd: boxRoot })).stdout.trim();
  t.check({
    list: await fs.readFile(path.join(boxRoot, LIST), "utf8"),
    remotes: await inBox(["remote"]),
    commits: await inBox(["log", "--all", "--format=%s"]),
    // The answer's commit must not be there to find, even by its id.
    objects: (await inBox(["cat-file", "--batch-all-objects", "--batch-check=%(objectname)"])).includes(after),
    settings: await fs.readFile(path.join(boxRoot, ".claude/settings.json"), "utf8"),
  }, { list: "- eggs\n", remotes: "", commits: "Start the list", objects: false, settings: any(String).includes("WebSearch") });
});
