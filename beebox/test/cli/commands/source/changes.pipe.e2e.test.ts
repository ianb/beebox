// # `bbx source changes` into a pipe
//
// A long change log piped to another program arrives whole. The command used
// to exit before the pipe had taken everything, which cut the output in the
// middle of a line.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { spawn } from "node:child_process";
import * as path from "node:path";
import { runSource } from "../../../../src/core/sources/run/core.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { fakeRecipe, okResult, POSTING_SCHEMA, quietSend, writeRecordSchema, writeSourceCard } from "../../../helpers/source-fixtures.js";

const BBX = path.resolve(import.meta.dirname, "../../../../bin/bbx");

/** Run `bbx source changes` with stdout as a pipe that is read slowly, as a busy `jq` would. */
function pipedLines(boxRoot: string): Promise<{ code: number | null; lines: number; lastLineWhole: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn(BBX, ["source", "changes", "jobs", "--after", "1"], { cwd: boxRoot, stdio: ["ignore", "pipe", "inherit"] });
    const chunks: Buffer[] = [];
    child.stdout.pause();
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    // The reader starts late: the command has finished writing by then.
    setTimeout(() => child.stdout.resume(), 1500);
    child.on("error", reject);
    child.on("close", (code) => {
      const text = Buffer.concat(chunks).toString("utf8");
      resolve({ code, lines: text.split("\n").filter((line) => line !== "").length, lastLineWhole: text.endsWith("}\n") });
    });
  });
}

void test("a change log larger than a pipe's buffer arrives whole", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  await writeSourceCard(box.root, { name: "jobs", frontmatter: ["recipe: jobs", "schema: posting", "returns: full-set"] });
  const recipe = fakeRecipe();
  const read = async (count: number, now: string): Promise<void> => {
    const records = Array.from({ length: count }, (_x, i) => ({ id: `p${String(i)}`, data: { title: `Designer ${"x".repeat(1000)} ${String(i)}` } }));
    recipe.next(okResult(records));
    await runSource(box.root, { name: "jobs", launch: recipe.launch, now, send: quietSend });
  };
  // The first read is a baseline and logs no record; the second adds 300 records of about 1 KB each.
  await read(1, "2026-03-01T08:00:00.000Z");
  await read(301, "2026-03-01T09:00:00.000Z");
  t.check(await pipedLines(box.root), { code: 0, lines: 300, lastLineWhole: true });
});
