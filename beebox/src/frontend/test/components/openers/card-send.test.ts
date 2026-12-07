// # Sending from a card: a button press or an opener
//
// `sendCardMessage` (plan:card-action-buttons) dispatches a fresh typed
// emission marked with its card and never touches the composer. Its outcome is
// the receipt's: `refused` when nothing was dispatched (pressing again is
// safe), `failed` when the box did not accept it (the failed-sends list's Retry
// reuses the message id, so the button stays latched), `sent` otherwise.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { cardMessageRef, sendCardMessage } from "../../../src/components/openers/card-send.js";
import type { EmissionDispatch } from "../../../src/components/chat/conversation/use-bound-emission/hook.js";
import type { Emission } from "../../../src/input/emission.js";
import type { Receipt } from "../../../src/input/targets/receipts.js";

/** A dispatch handle that records what it was given and answers with `receipt`. */
function fakeDispatch(receipt: (emission: Emission) => Receipt | Error) {
  const log: string[] = [];
  const sent: Emission[] = [];
  const send = (emission: Emission): Promise<Receipt> => {
    const answer = receipt(emission);
    if (answer instanceof Error) throw answer;
    sent.push(emission);
    return Promise.resolve(answer);
  };
  const dispatch: EmissionDispatch = Object.assign(send, {
    stage() {}, release: () => { log.push("release"); }, currentSessionId: () => null, assignedSessionId: async () => "session",
  });
  return { dispatch, log, sent };
}

const press = { text: "Next", cardRef: "_content/Lesson 3.doc.card" };

// ## A press sends its words, marked with its card
//
// The ref gets the leading `/` the agent reads elsewhere (`<user-selection
// ref>`); no attachments or selections ride along.
void test("A press dispatches its own words with fromCard, and a sent receipt is sent.", async (t) => {
  const fake = fakeDispatch((e) => ({ disposition: "sent", emissionId: e.id, deduplicated: false }));
  const notices: string[] = [];
  t.check(await sendCardMessage({ disabledReason: undefined, capture: () => fake.dispatch, notify: (m) => notices.push(m) }, press), "sent");
  t.check(fake.sent, [{ id: any(String), origin: "typed", text: "Next", images: [], files: [], selections: [], diarized: false, fromCard: { ref: "/_content/Lesson 3.doc.card" } }]);
  t.check(notices, []);
});

void test("A queued receipt counts as sent.", async (t) => {
  const fake = fakeDispatch((e) => ({ disposition: "queued", emissionId: e.id }));
  t.check(await sendCardMessage({ disabledReason: undefined, capture: () => fake.dispatch, notify: () => {} }, press), "sent");
});

// ## Refused: nothing was dispatched
void test("A chat that cannot send, a capture that throws, or a staging failure refuses with a notice.", async (t) => {
  const notices: string[] = [];
  const notify = (m: string) => notices.push(m);
  const never = () => { throw new Error("capture should not run"); };
  t.check(await sendCardMessage({ disabledReason: "Choosing conversation…", capture: never, notify }, press), "refused");
  t.check(await sendCardMessage({ disabledReason: undefined, capture: () => { throw new Error("Wait for the conversation to resolve"); }, notify }, press), "refused");
  const staging = fakeDispatch(() => new Error("Storage is full"));
  t.check(await sendCardMessage({ disabledReason: undefined, capture: () => staging.dispatch, notify }, press), "refused");
  t.check({ notices, log: staging.log }, {
    notices: ["Choosing conversation…", "Wait for the conversation to resolve", "Storage is full"],
    log: ["release"],
  });
});

// ## Failed: dispatched, and the box did not accept it
//
// A 409 settles as a rejected receipt rather than a thrown error; it still
// has to read as not sent.
void test("A rejected receipt is failed, with the reason in the notice.", async (t) => {
  const fake = fakeDispatch((e) => ({ disposition: "rejected", emissionId: e.id, reason: "Another message took the turn" }));
  const notices: string[] = [];
  t.check(await sendCardMessage({ disabledReason: undefined, capture: () => fake.dispatch, notify: (m) => notices.push(m) }, press), "failed");
  t.check(notices, ["Not sent: Another message took the turn"]);
});

void test("cardMessageRef gives exactly one leading slash.", async (t) => {
  t.check(["_content/A.doc.card", "/_content/A.doc.card", "//x.card"].map(cardMessageRef), ["/_content/A.doc.card", "/_content/A.doc.card", "/x.card"]);
});
