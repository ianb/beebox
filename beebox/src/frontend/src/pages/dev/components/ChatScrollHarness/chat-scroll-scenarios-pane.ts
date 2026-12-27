/**
 * Card-pane scenarios for the dev scroll harness: the chat shares a flex row
 * with the card pane, so opening or closing a card (or resizing the window)
 * changes the scroller's width and rewraps every message. A reader at the
 * bottom stays at the bottom; a reader mid-log keeps their reading point.
 * A focused card (every open card, on a phone) hides the transcript instead.
 */

import type { Scenario } from "./chat-scroll-steps";

export const PANE_SCENARIOS: Scenario[] = [
  {
    name: "pane-close-preserves-reading-anchor",
    description: "A reader partway through a narrow transcript hides the adjacent card pane. The transcript widens and rewraps, but the visible reading point must stay on screen.",
    steps: [
      { k: "wrapWidth", px: 460 },
      { k: "userDrag", toTop: 900, observeReadingPosition: true },
      { k: "resizeWidth", px: 900 },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalAtBottom: false,
      driftWhileAwayAtMost: 8,
    },
  },
  {
    name: "pane-open-preserves-reading-anchor",
    description: "A reader partway through a wide transcript opens a card beside it. The transcript narrows and rewraps taller; the visible reading point must stay on screen.",
    steps: [
      { k: "wrapWidth", px: 900 },
      { k: "userDrag", toTop: 900, observeReadingPosition: true },
      { k: "resizeWidth", px: 460 },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalAtBottom: false,
      driftWhileAwayAtMost: 8,
    },
  },
  {
    name: "pane-close-keeps-bottom",
    description: "The 2026-10-12 desktop repro: at the bottom of a narrow transcript, close the card. The content gets shorter, the browser clamps first, and the reader must still be at the bottom.",
    steps: [
      { k: "wrapWidth", px: 460 },
      { k: "button", behavior: "instant" },
      { k: "wait", ms: 150 },
      { k: "resizeWidth", px: 900 },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalAtBottom: true,
      finalFromBottomAtMost: 4,
      leftBottomWithoutIntent: false,
    },
  },
  {
    name: "pane-open-keeps-bottom",
    description: "At the bottom of a wide transcript, open a card. The content rewraps taller above the reader; the bottom stays the bottom.",
    steps: [
      { k: "wrapWidth", px: 900 },
      { k: "button", behavior: "instant" },
      { k: "wait", ms: 150 },
      { k: "resizeWidth", px: 460 },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalAtBottom: true,
      finalFromBottomAtMost: 4,
      leftBottomWithoutIntent: false,
    },
  },
  {
    name: "card-over-chat-keeps-reading-place",
    description: "Partway through a transcript, open a card over it and close the card again. Measured while hidden, the transcript read as at its bottom, and closing the card went there.",
    steps: [
      { k: "userDrag", toTop: 900 },
      { k: "wait", ms: 500 },
      { k: "hide" },
      { k: "wait", ms: 150 },
      { k: "show" },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalAtBottom: false,
      writesAtMost: 0,
    },
  },
  {
    name: "card-over-chat-keeps-bottom-across-growth",
    description: "At the bottom, open a card over the transcript while a reply arrives, then close the card. The new text is below, unread, and the reader has not moved.",
    steps: [
      { k: "hide" },
      { k: "append", px: 700, role: "assistant" },
      { k: "wait", ms: 150 },
      { k: "show" },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalAtBottom: false,
      finalHasUnseenContent: true,
      writesAtMost: 0,
    },
  },
  {
    name: "card-over-chat-send",
    description: "Send a message while a card covers the transcript. Closing the card shows the message at the top, as a send with the transcript in view does.",
    steps: [
      { k: "userDrag", toTop: 900 },
      { k: "wait", ms: 500 },
      { k: "hide" },
      { k: "send", px: 60 },
      { k: "wait", ms: 500 },
      { k: "show" },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalUserMessageTopAtMost: 4,
    },
  },
  {
    name: "card-over-chat-send-then-long-reply",
    description: "Send while a card covers the transcript, and let a long reply finish before closing it. Saved history replaces the message's row. Closing the card still shows the message at the top, not the end of the reply.",
    steps: [
      { k: "userDrag", toTop: 900 },
      { k: "wait", ms: 500 },
      { k: "hide" },
      { k: "send", px: 60 },
      { k: "append", px: 2400, role: "assistant" },
      { k: "wait", ms: 200 },
      { k: "changeTail", operation: "rekey-user" },
      { k: "wait", ms: 200 },
      { k: "show" },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalUserMessageTopAtMost: 4,
      finalFromBottomAtLeast: 1000,
    },
  },
  {
    name: "send-then-card-over-long-reply",
    description: "Send with the transcript in view, then open a card while a long reply arrives and saved history replaces the message's row. Closing the card shows the message at the top, where it was.",
    steps: [
      { k: "send", px: 60 },
      { k: "wait", ms: 500 },
      { k: "hide" },
      { k: "append", px: 2400, role: "assistant" },
      { k: "wait", ms: 200 },
      { k: "changeTail", operation: "rekey-user" },
      { k: "wait", ms: 200 },
      { k: "show" },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalUserMessageTopAtMost: 4,
      finalFromBottomAtLeast: 1000,
    },
  },
  {
    name: "send-then-card-during-send-ease",
    description: "The same, with the card opened while the send is still easing the message to the top.",
    steps: [
      { k: "send", px: 60 },
      { k: "wait", ms: 30 },
      { k: "hide" },
      { k: "append", px: 2400, role: "assistant" },
      { k: "wait", ms: 500 },
      { k: "changeTail", operation: "rekey-user" },
      { k: "wait", ms: 200 },
      { k: "show" },
      { k: "wait", ms: 300 },
    ],
    expect: {
      finalUserMessageTopAtMost: 4,
      finalFromBottomAtLeast: 1000,
    },
  },
];
