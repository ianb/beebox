// # One run of a trick for a button
//
// Its limits, its queue, and what is taken out of its output.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import * as path from "node:path";
import { getOrCreateAgentToken } from "../../../../src/core/agent/token.js";
import { runButtonTrick } from "../../../../src/webapp/routes/view-trick/run.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";

void test("a button's run is limited, waits its turn, and gives no secret away", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  await box.write("src/tricks/scripts/probe/index.ts", `import * as fs from "node:fs/promises";
const input = JSON.parse(process.argv[2]!);
const log = process.env.BBX_BOX_ROOT + "/order.txt";
if (input === "secret") console.log(JSON.stringify({ ["k" + process.env.BBX_AGENT_TOKEN]: ["is " + process.env.BBX_AGENT_TOKEN, 5, null, true] }));
else if (input === "secret-crash") { console.error("token " + process.env.BBX_AGENT_TOKEN); process.exitCode = 3; }
else if (input === "hang") await new Promise((resolve) => setTimeout(resolve, 60_000));
else if (input === "flood") process.stdout.write("x".repeat(2 * 1024 * 1024));
else if (input === "words") console.log("Done!");
else { await fs.appendFile(log, "start "); await new Promise((resolve) => setTimeout(resolve, 100)); await fs.appendFile(log, "end "); console.log("null"); }
`);
  const token = getOrCreateAgentToken(box.root);
  const tricksDir = path.join(box.root, "src/tricks");
  const run = (input: unknown, timeoutMs?: number) => runButtonTrick({
    boxRoot: box.root, tricksDir, name: "probe", entryPoint: path.join(tricksDir, "scripts/probe/index.ts"), input, ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });

  t.check(await run("secret"), { kind: "answered", value: { "k[hidden]": ["is [hidden]", 5, null, true] } });
  const crash = await run("secret-crash");
  t.check(crash, { kind: "broken", detail: str`exited 3, and its standard output is not one JSON value\ntoken [hidden]${any(String)}` });
  t.check(JSON.stringify(crash).split(token).length - 1, 0);
  t.check(await run("words"), { kind: "broken", detail: "exited 0, and its standard output is not one JSON value" });
  t.check(await run("flood"), { kind: "broken", detail: "printed more than 1 MB" });
  t.check(await run("hang", 1500), { kind: "broken", detail: "stopped after 1.5 seconds" });

  // Two quick presses: the second starts after the first ends.
  t.check(await Promise.all([run(1), run(2)]), [{ kind: "answered", value: null }, { kind: "answered", value: null }]);
  t.check(await box.read("order.txt"), "start end start end ");
});
