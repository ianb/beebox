// figurePoint.save keeps a figure's state where `bbx figure run --at` reads it,
// under the id the page picked, and refuses a recording over the limit or an id
// that could name another path. The CLI's reader is checked on the same file.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { readFigureState, replayTimeout, stateNotes } from "../../../../src/cli/commands/figure/state-file.js";
import { FIGURE_INPUTS_MAX_BYTES } from "../../../../src/shared/figure-point.js";
import { appRouter } from "../../../../src/webapp/trpc/routers.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { trpcContext } from "../../../helpers/trpc-context.js";

const ID = "0b6c1f0e-6b1f-4a52-9d53-3f1f6f0f2a11";
const state = {
  version: 1 as const, card: "/_content/figures/Orbit.figure.card", embed: "speed=2", point: { x: 300, y: 200 },
  recording: { seed: 42, at: 240, exact: false, params: { speed: 2 }, inputs: [{ tick: 3, type: "param", name: "speed", value: 4 }] },
};

async function box(t: Test): Promise<string> {
  const tmp = await makeTmpBox({ git: true });
  t.teardown(() => tmp.cleanup());
  return tmp.root;
}

void test("A saved state is what --at reads", async (t) => {
  const boxRoot = await box(t);
  const saved = await appRouter.createCaller(trpcContext({ boxRoot })).figurePoint.save({ id: ID, state });
  t.check(saved, { path: `_tmp/chat/${ID}/figure-state.json` });
  const read = await readFigureState(boxRoot, saved.path);
  t.check(read, { ...state, savedAt: any(String) });
  t.check(stateNotes(read), ["the ring marks the selected point, 300,200; the figure's code as it is now drew this", "this may be one tick later than what was on screen"]);
  // A long replay gets time for its ticks, up to ten minutes.
  t.check([240, 20_000, 1_000_000].map((at) => replayTimeout({ ...read, recording: { ...read.recording, at } }, 60_000)), [60_000, 200_000, 600_000]);
});

void test("A recording over the limit and an id that is not a UUID are refused, and nothing is written", async (t) => {
  const boxRoot = await box(t);
  const caller = appRouter.createCaller(trpcContext({ boxRoot }));
  const long = { ...state, recording: { ...state.recording, inputs: [{ type: "text", text: "x".repeat(FIGURE_INPUTS_MAX_BYTES) }] } };
  await t.checkThrows(() => caller.figurePoint.save({ id: ID, state: long }), "TRPCError");
  await t.checkThrows(() => caller.figurePoint.save({ id: "../../../evil", state }), "TRPCError");
  t.check((await fs.readdir(path.join(boxRoot, "_tmp"), { recursive: true }).catch(() => [])).filter((f) => f.includes("figure-state")), []);
});

void test("--at says why a file cannot be used", async (t) => {
  const boxRoot = await box(t);
  await fs.writeFile(path.join(boxRoot, "bad.json"), "{");
  await fs.writeFile(path.join(boxRoot, "other.json"), "{\"version\":2}");
  await t.checkThrows(() => readFigureState(boxRoot, "_tmp/chat/gone/figure-state.json"), "FigureRunError: --at _tmp/chat/gone/figure-state.json: no such file. A figure's state is kept for a week. If the message came just now, the page may still be saving it: try once more; after that, it could not be saved. The message's state attribute still says the tick, params and seed");
  await t.checkThrows(() => readFigureState(boxRoot, "../x.json"), "FigureRunError: --at ../x.json: not inside this box");
  await t.checkThrows(() => readFigureState(boxRoot, "bad.json"), "FigureRunError");
  await t.checkThrows(() => readFigureState(boxRoot, "other.json"), "FigureRunError");
});
