// # tRPC actions: answer / dismiss
//
// `actions.answer` and `actions.dismiss` are the procedures the frontend uses to
// resolve a question (the raw `/api/actions/answer` route was removed). Each
// delegates to the shared command, then emits a bus event so live surfaces
// refresh. A command failure surfaces as a `BAD_REQUEST` TRPCError.

import { test } from "tap";
import { isoDate } from "@ianbicking/tap-check/check";
import "@ianbicking/tap-check/tap";
import { actionsRouter } from "../../../../src/webapp/trpc/routers/actions.js";
import type { TrpcContext } from "../../../../src/webapp/trpc/context.js";
import type { EventBus } from "../../../../src/core/event-bus/core.js";
import { TRPCError } from "@trpc/server";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { trpcContext } from "../../../helpers/trpc-context.js";
import { consoleLines } from "../../../helpers/console-lines.js";

// Minimal tRPC context — the actions procedures read only boxRoot + eventBus.
// The eventBus stub records what was emitted so we can assert on it.
function contextFor(box: { root: string }) {
  const events: { event: string; data: unknown }[] = [];
  const eventBus: EventBus = {
    emit: (event, data) => { events.push({ event, data }); return 0; },
    emitTransient: () => {},
    readSince: () => [],
    readRecent: () => [],
    subscribe: () => ({ unsubscribe: () => {} }),
    prune: () => 0,
    close: () => {},
  };
  const ctx: TrpcContext = trpcContext({ boxRoot: box.root, boxSlug: "t", eventBus });
  return { caller: actionsRouter.createCaller(ctx), events };
}

async function attempt(fn: () => Promise<unknown>) {
  try {
    return await fn();
  } catch (e) {
    return e instanceof TRPCError ? `THREW:${e.code}:${e.message}` : `THREW:${String(e)}`;
  }
}

const SELECT = `---
prompt: Pick one
input:
  type: select
  options:
    - {id: red, label: Red}
    - {id: blue, label: Blue}
directive: Use the picked color
---
`;

// ## answer resolves the card and emits `question-answered`
void test("answer resolves the card and emits `question-answered`", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write("_bookkeeping/questions/Color.question.card", SELECT);
  const { caller, events } = contextFor(box);

  const res = await caller.answer({ questionPath: "_bookkeeping/questions/Color.question.card", answer: "Red" });
  t.check(res, { success: true, message: "Question answered", path: "_bookkeeping/questions/Color.question.card" });

  t.checkText(await box.read("_bookkeeping/questions/Color.question.card"), `---
type: question
prompt: Pick one
input:
  type: select
  options:
    - id: red
      label: Red
    - id: blue
      label: Blue
directive: Use the picked color
answer:
  text: Red
  selected: red
answered-at: «date»
answered-via: web
---`);

  t.check(events, [
    { event: "question-answered", data: { path: "_bookkeeping/questions/Color.question.card", answer: "Red", selectedId: undefined, timestamp: isoDate() } },
  ]);
});

// ## a reply that is neither yes nor no is reported as a dismissal
//
// The form sends Yes or No, but the procedure also takes words alone. Words that
// are neither put the question away, so the event and message must not say answered.
void test("a reply that is neither yes nor no is reported as a dismissal", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(async () => { await box.cleanup(); });
  const questionPath = "_bookkeeping/questions/Archive.question.card";
  await box.write(questionPath, "---\nprompt: Archive this thread?\ninput:\n  type: confirm\n---\n");
  const { caller, events } = contextFor(box);

  t.check(await caller.answer({ questionPath, answer: "Ask Dana first" }), { success: true, message: "Question dismissed with a note", path: questionPath });
  t.check(events, [{ event: "question-dismissed", data: { path: questionPath, timestamp: isoDate() } }]);
});

// ## answer surfaces a command failure as BAD_REQUEST
//
// Answering a card that doesn't exist fails in the command; the procedure turns it
// into a `BAD_REQUEST`:
void test("Answering a card that doesn't exist fails in the command; the procedure turns...", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  const { caller } = contextFor(box);

  const warnings = consoleLines(t, "warn");
  const out = await attempt(() => caller.answer({ questionPath: "_bookkeeping/questions/Nope.question.card", answer: "Red" }));
  t.check(out, "THREW:BAD_REQUEST:Could not load card: _bookkeeping/questions/Nope.question.card");
  // The server log keeps the cause the caller's message leaves out:
  const nope = `${box.root}/_bookkeeping/questions/Nope.question.card`;
  t.check(warnings(), [`Could not load card ${nope}: Error: ENOENT: no such file or directory, open '${nope}'`]);
});

// ## dismiss flips the card and emits `question-dismissed`
void test("dismiss flips the card and emits `question-dismissed`", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write("_bookkeeping/questions/Color.question.card", SELECT);
  const { caller, events } = contextFor(box);

  const res = await caller.dismiss({ questionPath: "_bookkeeping/questions/Color.question.card" });
  t.check(res, { success: true, message: "Question dismissed", path: "_bookkeeping/questions/Color.question.card" });

  t.checkText(await box.read("_bookkeeping/questions/Color.question.card"), `---
type: question
prompt: Pick one
input:
  type: select
  options:
    - id: red
      label: Red
    - id: blue
      label: Blue
directive: Use the picked color
dismissed-at: «date»
---`);

  t.check(events, [{ event: "question-dismissed", data: { path: "_bookkeeping/questions/Color.question.card", timestamp: isoDate() } }]);
});

// ## dismiss rejects a non-pending question as BAD_REQUEST
void test("dismiss rejects a non-pending question as BAD_REQUEST", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write(
    "_bookkeeping/questions/Color.question.card",
    // A coherent answered card carries answer + answered-at (schema-required).
    SELECT.replace(
      "---\n",
      "---\nanswered-at: 2026-01-01T00:00:00-07:00\nanswer:\n  text: Red\n  selected: red\n",
    ),
  );
  const { caller } = contextFor(box);

  const out = await attempt(() => caller.dismiss({ questionPath: "_bookkeeping/questions/Color.question.card" }));
  t.check(out, "THREW:BAD_REQUEST:Question is answered, not pending; only a pending question can be dismissed");
});

// ## Absolute paths are rejected at the web boundary
//
// The tRPC input is box-relative only: an absolute `questionPath` is refused at
// input validation (a `BAD_REQUEST`), before the command runs — even one that
// would resolve inside the box. The CLI still accepts inside-the-box absolutes;
// the web boundary does not.
void test("The tRPC input is box-relative only:", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  await box.write("_bookkeeping/questions/Color.question.card", SELECT);
  const { caller } = contextFor(box);

  const absPath = `${box.root}/_bookkeeping/questions/Color.question.card`;

  const ans = await attempt(() => caller.answer({ questionPath: absPath, answer: "Red" }));
  t.check(ans, `THREW:BAD_REQUEST:[
  {
    "code": "custom",
    "path": [
      "questionPath"
    ],
    "message": "questionPath must be box-relative, not absolute"
  }
]`);

  const dis = await attempt(() => caller.dismiss({ questionPath: absPath }));
  t.check(dis, `THREW:BAD_REQUEST:[
  {
    "code": "custom",
    "path": [
      "questionPath"
    ],
    "message": "questionPath must be box-relative, not absolute"
  }
]`);

  t.check(await box.read("_bookkeeping/questions/Color.question.card"), SELECT);
});
