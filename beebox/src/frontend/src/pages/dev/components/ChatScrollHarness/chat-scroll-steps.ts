/**
 * The step vocabulary of the dev scroll harness (/dev/chat-scroll). Each step
 * models one real force on the chat scroller; the scenarios that compose them
 * live in chat-scroll-scenarios.ts, the runner in chat-scroll-runner.ts.
 */

export type Step =
  /** A new message of `px` height lands at the bottom. */
  | { k: "append"; px: number; role: "user" | "assistant" }
  /** The user sends: a user message lands, takes the last-turn spacer, and the
   *  controller anchors it to the top of the viewport. */
  | { k: "send"; px: number }
  /** Grow the last message `chunks` times by `chunkPx`, every `intervalMs`. */
  | { k: "stream"; chunks: number; intervalMs: number; chunkPx: number }
  /** Replace the streamed message with a shorter final one; the last-turn
   *  spacer remains to protect the reading position. */
  | { k: "finalize"; shrinkBy: number }
  /** Completion removes, replaces, or reorders the final items. */
  | { k: "changeTail"; operation: "remove" | "remove-and-rekey" | "rekey-user" | "swap" }
  /** Load `count` older messages above (captureForPrepend runs first). */
  | { k: "prepend"; count: number }
  /** Set the below-list chrome height — clientHeight moves, content doesn't. */
  | { k: "chromeResize"; px: number }
  /** Enter the narrow, wrapping transcript used to reproduce a side pane. */
  | { k: "wrapWidth"; px: number }
  /** Resize that wrapping transcript as a pane is shown or hidden. */
  | { k: "resizeWidth"; px: number }
  /** A card takes the whole screen, so the transcript is `display: none`; then it is shown again. */
  | { k: "hide" }
  | { k: "show" }
  /** An existing message grows in place (an image finishing decode). */
  | { k: "imageDecode"; msgIndex: number; px: number }
  /** Mount a real lazy img without a source. Its intrinsic size is unknown. */
  | { k: "mountImage"; msgIndex: number; heightPx: number }
  /** Assign that img a deterministic data-SVG source and await its load. This
   *  exercises browser image layout, but not network-driven lazy deferral. */
  | {
    k: "completeImage";
    msgIndex: number;
    expectedPlacement: "above" | "below" | "visible";
    expectedHeightPx: number;
  }
  /** Grow the last message by `px` on each of `frames` consecutive animation
   *  frames — cached images laying out one per frame, each frame's growth
   *  landing after the previous write's scroll event. */
  | { k: "growPerFrame"; frames: number; px: number }
  /** Grow the last message, then grow it AGAIN inside the same resize-observer
   *  pass — after the controller's write, before the browser delivers that
   *  write's scroll event. A real thread does this on every load. */
  | { k: "growTwiceInOnePass"; px: number; againPx: number }
  /** A real wheel: dispatch the event AND move scrollTop, as a browser does. */
  | { k: "userWheel"; deltaY: number }
  /** A scrollbar-thumb drag: scrollTop write with no input event at all. */
  | { k: "userDrag"; toTop: number; observeReadingPosition?: boolean }
  /** Momentum: a run of scroll events with NO input events (the iOS fling the
   *  old controller had to guess about). Reversals are counted. */
  | { k: "fling"; steps: number; stepPx: number; intervalMs: number }
  /** The floating scroll-to-bottom button. */
  | { k: "button"; behavior: ScrollBehavior }
  /** Open a thread: empty the list and start the bounded open-phase hold. */
  | { k: "openThread" }
  /** The first history render has landed — end the hold. With `awaitImage`,
   *  the hold waits for the next `imageDecode` step first, the way the real
   *  controller waits for the transcript's nearby images. */
  | { k: "settleOpen"; awaitImage?: boolean }
  /** Mobile keyboard: shrink the frame, hold, restore. */
  | { k: "keyboardClamp"; px: number; holdMs: number }
  | { k: "wait"; ms: number };

/** Declarative outcome check, evaluated against the run's measured summary. */
export interface Expectation {
  /** Within the at-bottom margin when the scenario ends. */
  finalAtBottom?: boolean;
  /** Unused scroll range below the current viewport. */
  finalSpareAtMost?: number;
  /** Expected newest user offset after deliberate scrolling. */
  finalUserMessageTopNear?: number;
  /** Distance from the bottom at the end, in px. */
  finalFromBottomAtMost?: number;
  /** Content must have grown past the fold and stayed there (no follow). */
  finalFromBottomAtLeast?: number;
  /** Worst drift off the bottom during any moment the controller claimed atBottom. */
  maxFromBottomWhileAtBottomAtMost?: number;
  /** The view left the bottom with no user input anywhere near it. */
  leftBottomWithoutIntent?: boolean;
  /** Scroll movement the controller caused while the reader was away from the bottom. */
  driftWhileAwayAtMost?: number;
  /** The "new content below" badge state at the end. */
  finalHasUnseenContent?: boolean;
  /** Offset of the newest user message from the scroller's top edge (the send anchor). */
  finalUserMessageTopAtMost?: number;
  /** Programmatic `scrollTop` writes the controller made during the run. */
  writesAtMost?: number;
  /** Backwards jumps in scrollTop observed during a fling — a yank. */
  flingReversalsAtMost?: number;
}

/** A named script plus the outcome it asserts. The scripts live in
 *  chat-scroll-scenarios.ts (and chat-scroll-scenarios-open.ts). */
export interface Scenario {
  name: string;
  description: string;
  steps: Step[];
  expect: Expectation;
}

export interface RunSummary {
  scenario: string;
  durationMs: number;
  finalAtBottom: boolean;
  finalSpare: number;
  finalFromBottom: number;
  finalHasUnseenContent: boolean;
  finalUserMessageTop: number;
  maxFromBottomWhileAtBottom: number;
  leftBottomCount: number;
  reachedBottomCount: number;
  leftBottomWithoutIntent: boolean;
  driftWhileAwayPx: number;
  flingReversals: number;
  writes: number;
  samples: number;
  pass: boolean;
  failures: string[];
}
