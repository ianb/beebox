// # debug-log-forwarder: a line logged while the box is away is not lost
//
// An upload that dies with the connection logs its failure at the moment
// nothing can be sent. The line is kept and sent when the box next answers.

import { mock } from "node:test";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createDebugLogForwarder, type ForwardedLine } from "../../src/lib/debug-log-forwarder.js";

class AwayError extends Error {
  constructor() {
    super("away");
    this.name = "AwayError";
  }
}
class RefusedError extends Error {
  constructor() {
    super("refused");
    this.name = "RefusedError";
  }
}

const line = (message: string): ForwardedLine => ({ level: "error", message, at: "2026-12-21T10:00:00.000Z" });
const settle = () => new Promise<void>((resolve) => { setImmediate(resolve); });

void test("Lines the box never answered go out again; lines it refused do not", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.teardown(() => { mock.timers.reset(); });
  const sent: string[] = [];
  let failure: Error | null = new AwayError();
  let box = "a";
  const forwarder = createDebugLogForwarder({
    currentBox: () => box,
    submit: async (batch, { late }) => {
      sent.push(`${late ? "late" : "fresh"}: ${batch.length > 3 ? `${String(batch.length)} from ${batch[0]?.message ?? ""}` : batch.map((l) => l.message).join(",")}`);
      if (failure !== null) throw failure;
    },
    isUnreachable: (error) => error instanceof AwayError,
  });
  forwarder.add(line("a"));
  forwarder.add(line("b"));
  mock.timers.tick(500);
  await settle();
  forwarder.boxAnswered();
  await settle();
  t.check(sent.splice(0), ["fresh: a,b", "late: a,b"]);

  // Another box answering does not get this box's lines.
  failure = null;
  box = "b";
  forwarder.boxAnswered();
  await settle();
  t.check(sent, []);
  box = "a";

  // Still kept after a second failure; gone once the box takes them.
  forwarder.boxAnswered();
  await settle();
  forwarder.boxAnswered();
  t.check(sent.splice(0), ["late: a,b"]);

  failure = new RefusedError();
  forwarder.add(line("c"));
  mock.timers.tick(500);
  await settle();
  forwarder.boxAnswered();
  t.check(sent.splice(0), ["fresh: c"]);

  // The newest 100 are kept.
  failure = new AwayError();
  for (let i = 0; i < 130; i++) forwarder.add(line(`n${String(i)}`));
  mock.timers.tick(500);
  await settle();
  sent.length = 0;
  forwarder.boxAnswered();
  t.check(sent, ["late: 100 from n30"]);
});
