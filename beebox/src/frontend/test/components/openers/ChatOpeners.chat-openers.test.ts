// # Empty-chat openers
//
// An unstarted chat opens on suggestions instead of a bare "start a
// conversation" line: `ChatOpeners` renders the place's openers, and clicking one
// sends it as the person's message.
//
// The frontend tests run under plain Node with no DOM, so what a click does
// lives in `clickOpener` — a plain function the button's `onClick` calls — and is
// tested directly. The contracts that matter: the sent text is the opener
// verbatim; the set latches before the send settles, so an impatient
// double-click can't queue two turns; a click that dispatched nothing (the chat
// could not send yet) re-arms it; and a place page's standing openers re-arm
// once the chat beside them has taken the send, but not while a click is still
// waiting on its receipt (plan:card-action-buttons).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatOpeners, clickOpener, latchAfterChatChange, latchAfterSettle, openersDisabled } from "../../../src/components/openers/ChatOpeners.js";
import type { CardSendOutcome } from "../../../src/components/openers/card-send.js";

globalThis.React = React;

function markup(openers: string[]): string {
  return renderToStaticMarkup(
    React.createElement(ChatOpeners, { openers, onSendOpener: () => Promise.resolve("sent" as const) }),
  );
}

/** A standalone stand-in for the component's `sent` state; `sent()` reads it. */
function clicker(onSendOpener: (text: string) => Promise<CardSendOutcome>) {
  let sent = false;
  const click = (text: string) => clickOpener({ alreadySent: () => sent, setSent: (value) => { sent = value; }, onSendOpener }, text);
  return Object.assign(click, { sent: () => sent });
}

// ## An established box — no openers — renders nothing at all
//
// The agent removes the openers once the box is in regular use, and the chat
// falls back to its plain empty-state line. This is the normal end state.
void test("The agent removes the openers once the box is in regular use, and the chat fa...", async (t) => {
  t.check(markup([]), "");
});

// ## Clicking an opener sends that opener's text, verbatim
void test("Clicking an opener sends that opener's text, verbatim", async (t) => {
  const sent: string[] = [];
  const click = clicker(async (text) => { sent.push(text); return "sent"; });
  t.check(await click("Show me what changed today."), "sent");

  t.check(sent, [
    "Show me what changed today.",
  ]);
});

// ## A second click sends nothing
//
// Two turns from one impatient double-click was the failure mode; the first
// click latches the whole set before its send settles, so a second click while
// it is in flight, or after, is a no-op rather than a second message.
void test("Two turns from one impatient double-click was the failure mode; the first cli...", async (t) => {
  const sent: string[] = [];
  let settle: (outcome: CardSendOutcome) => void = () => {};
  const click = clicker((text) => { sent.push(text); return new Promise((resolve) => { settle = resolve; }); });
  const first = click("What can you do?");
  t.check(await click("What can you do?"), null);
  settle("sent");
  t.check(await first, "sent");

  t.check(await click("Let me tell you what this box is for."), null);

  t.check(sent, [
    "What can you do?",
  ]);
});

// A send the box did not accept stays latched: it is in the chat's
// failed-sends list, whose Retry reuses its message id.
void test("A failed send stays latched.", async (t) => {
  const click = clicker(async () => "failed");
  t.check(await click("Log a new loan"), "failed");
  t.check(click.sent(), true);
});

// ## A refused click re-arms the buttons
//
// The send can refuse before dispatching anything: the chat is still choosing
// its conversation. Nothing was sent, so the set re-arms and the next click is
// tried again.
void test("The send can refuse:", async (t) => {
  const attempts: string[] = [];
  let ready = false;
  const click = clicker(async (text) => { attempts.push(text); return ready ? "sent" : "refused"; });
  t.check(await click("Log a new loan"), "refused");

  t.check(click.sent(), false);

  ready = true;
  t.check(await click("Log a new loan"), "sent");

  t.check(click.sent(), true);

  t.check(await click("Log a new loan"), null);

  t.check(attempts, [
    "Log a new loan",
    "Log a new loan",
  ]);
});

// ## A place page's openers re-arm after the send
//
// On an empty chat the latch never needs to clear: the list unmounts once the
// first message lands. A place page keeps its openers beside a started chat, so
// there one send must not disable them for good (the 2026-10-09 A-lending walk:
// all three buttons stayed gray after one send). The place page passes
// `standing`, and the latch clears each time the chat beside it changes between
// busy and idle. While the chat is busy with the turn, the buttons stay disabled,
// which covers the double click.
void test("On an empty chat the latch never needs to clear:", async (t) => {
  t.check(latchAfterChatChange({ sent: true, standing: true, inFlight: false }), false);

  t.check(latchAfterChatChange({ sent: true, standing: false, inFlight: false }), true);

  // A click still waiting on its receipt stays latched through the change.
  t.check(latchAfterChatChange({ sent: true, standing: true, inFlight: true }), true);
});

// So a place-page opener goes from sent, to busy, to usable again:
void test("So a place-page opener goes from sent, to busy, to usable again:", async (t) => {
  const afterClick = { sent: true, busy: false };
  const chatPicksItUp = { sent: latchAfterChatChange({ sent: afterClick.sent, standing: true, inFlight: false }), busy: true };
  const turnEnds = { sent: latchAfterChatChange({ sent: chatPicksItUp.sent, standing: true, inFlight: false }), busy: false };
  t.check([afterClick, chatPicksItUp, turnEnds].map(openersDisabled), [
    true,
    true,
    false,
  ]);
});

// A standing set re-arms when its send settles, even after the turn went busy
// and idle while the send was in flight (the latch held through both changes);
// a once-only set keeps its latch.
void test("Settling re-arms a standing set and leaves a once-only set latched.", async (t) => {
  const busyThenIdleInFlight = latchAfterChatChange({ sent: latchAfterChatChange({ sent: true, standing: true, inFlight: true }), standing: true, inFlight: true });
  t.check([
    latchAfterSettle({ sent: busyThenIdleInFlight, standing: true }),
    latchAfterSettle({ sent: true, standing: false }),
  ], [false, true]);
});

// The empty chat's set stays disabled through the same changes.
void test("The empty chat's set stays disabled through the same changes.", async (t) => {
  const chatPicksItUp = { sent: latchAfterChatChange({ sent: true, standing: false, inFlight: false }), busy: false };
  t.check(openersDisabled(chatPicksItUp), true);
});
