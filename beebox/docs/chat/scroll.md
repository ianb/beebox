# Chat scroll

Verifying the message list's scroll behavior: the harness, the browser
procedure, the on-device trace, and what only a real phone can show.

## What it is

The chat message list's scroll behavior is layout behavior that tests can't
exercise ([dev stubs](../testing/dev-stubs.md)). Two instruments cover it, and a change to
`chat-scroll.ts`, `InteractiveChat-messages.tsx` (the list, the send anchor, the
spacer, the button) or the `/fakestream` stub should run both:

1. **The isolated harness at `/dev/chat-scroll`** — a fake chat of fixed-height
   blocks with scripted scenarios and measured expectations. This is the fast,
   deterministic one; run it first.
2. **The real app via `bin/browse`** — the procedure below, which is what
   catches the things the harness's fake DOM can't have (the real content
   wrapper's shape, the machine's send path, the mobile composer).

The model being verified: **the controller writes `scrollTop` only on a discrete
user action — open a thread, send, press the button — plus geometric
compensations for changes the reader cannot see. Content growth below the reader
never scrolls** (`docs/plans/chat-scroll-model.md`; the nested
`components/chat/AGENTS.md` has the invariants).

## The harness

```bash
bin/browse open /dev/chat-scroll
bin/browse eval 'window.__scrollHarness.runAll().then(rs=>JSON.stringify(rs.map(r=>[r.scenario,r.pass,r.failures])))'
```

Every scenario must PASS. `window.__scrollHarness` also exposes `run(name)`,
`scenarios()`, `state()`, `log()` and `reset()`; the page shows the same run as
a readout plus the controller's own trace. Scenarios live in
`pages/dev/components/chat-scroll-scenarios.ts` — a new device behavior belongs
there as a step and a scenario, not as a paragraph in this file. The measures a
scenario can assert on (`writes`, `driftWhileAwayPx`, `flingReversals`,
`finalUserMessageTop`, …) are produced in `chat-scroll-sampler.ts`, from the DOM,
never from what the controller says about itself.

A run takes ~40s. It is deterministic: the same seed, fixed pixel heights, and a
per-scenario reset that goes through the controller's open-thread path.

## Short-reply spacer regression (2026-10-05)

Completion retains the spacer instead of letting the browser clamp the sent
message downward. Scrolling and content growth remove only actual blank space
below the viewport. Real reply content below the fold does not consume that
minimum: it may be needed again after a keyboard resize or a shorter finalize.
If completion replaces or reorders the last item, its spacer restores any
shortage in the legal scroll range and any commit-time clamp before paint.
If the content being read disappears entirely, return to remaining content
instead of restoring a viewport inside blank space.

The spacer scenario group covers short completion, scrolling away, appended
content, another send, viewport shrink/restore, long-to-short completion, and
no-response removal, authoritative user-key replacement, and pending-bubble
reordering. Use `finalUserMessageTop` to check completion and the
actual scroll-range measurement to check consumption. Real chat `/fakestream`
sends check the composer wiring; they do not prove authoritative backend
finalization.

## Card pane open/close (2026-10-12)

The chat shares a flex row with the card pane, so opening or closing a card
changes only the scroller's width and rewraps every message. Closing a card
while at the bottom left the reader 2304 px above it: the browser clamped
`scrollTop` to the shorter content, then the content observer fired first and,
seeing no height change, applied the anchor delta to the clamped position. A
change in the scroller's border-box width is now a box resize, and a
box-resize anchor write starts from the last settled `scrollTop` when the
browser clamped the live one. Border-box width, because a classic scrollbar
appearing narrows `clientWidth` when content first overflows; that is growth,
not a resize, and must not hold the bottom. The scroller element is not replaced. The
`pane-*` harness scenarios cover open and close, at the bottom and mid-log.
In the real app, measure with a card open (`Here` menu → a card) on a
transcript long enough to scroll.

A focused card, and any open card on a phone, hides the transcript instead of
narrowing it. The controller keeps its last measured place while hidden
(`chat-scroll/hidden-spell.ts`); the `card-over-chat-*` scenarios cover it. In the
real app: scroll partway up, open the card and minimize it, and compare the top
line.

## The browser procedure

### Setup

```bash
bin/browse open "/chat?session=new"
```

The scroll container is `[data-testid="chat-scroller"]`, its inner content
wrapper is `.max-w-5xl`, and every turn wrapper inside it carries `data-role`
(`user` / `assistant` / …). The measurement primitive is the
distance-from-bottom:

```js
const s = document.querySelector('[data-testid="chat-scroller"]');
Math.round(s.scrollHeight - s.scrollTop - s.clientHeight);   // 0 == at the bottom
```

**Use `bin/browse eval --no-wait` for anything sampled mid-stream.** A plain
`eval` waits for the app to go idle, which for a streaming turn means it hands
you the settled page after the stream finished — every mid-stream sample comes
back identical and the check silently proves nothing.

### `/fakestream` vs a real turn

- **`/fakestream [chunks] [intervalMs] [chunkLen]`** streams deterministic text
  with **no backend** — ideal for the scroll mechanics. Two caveats: it
  short-circuits before the agent, so it finalizes via the synthetic
  `rollupStreamToEntry` path and cannot test the real finalize; and **in a
  server-backed session its content vanishes at finalize** (the authoritative
  history has no such turn), so `scrollHeight` collapses back when the stream
  ends. Sample while it is streaming, not after.
- **A real turn** exercises the genuine streaming + `reconcilePending` finalize.
  The agent is **slow to cold-start** (the first turn can take 20–30s to produce
  any output — `scrollHeight` sits flat until it does; that's the agent spinning
  up, not a scroll bug). Run at least one real turn for the finalize check.

### Send anchors the user message to the top

```bash
bin/browse fill bbx-composer-input "/fakestream 600 30 40"; bin/browse press Enter
sleep 1
bin/browse eval --no-wait '(()=>{const s=document.querySelector("[data-testid=chat-scroller]");const us=s.querySelectorAll("[data-role=user]");const u=us[us.length-1];return JSON.stringify({userTop:Math.round(u.getBoundingClientRect().top-s.getBoundingClientRect().top),top:Math.round(s.scrollTop),fb:Math.round(s.scrollHeight-s.scrollTop-s.clientHeight)});})()'
# expect userTop:0 — the new user message sits at the top of the viewport
```

Sending again must re-anchor to the newest user message. If `userTop` is far
from 0 on a short reply, suspect the last-turn spacer (`min-height` on the last
item, based on the scroller's CSS container height): without it the anchor position is not
a reachable scroll offset.

### The reply does not follow

Sample the same expression a few times a second apart while the stream runs:
`fb` must GROW, `top` must NOT change (the controller writes nothing), and
`userTop` must stay 0.

```bash
bin/browse eval --no-wait '(()=>{const s=document.querySelector("[data-testid=chat-scroller]");const b=document.querySelector("#bbx-chat-scroll-latest");return JSON.stringify({top:Math.round(s.scrollTop),fb:Math.round(s.scrollHeight-s.scrollTop-s.clientHeight),btn:!!b,emph:!!(b&&b.querySelector("span"))});})()'
# expect a growing fb, a fixed top, btn:true, emph:true
```

### The button returns to the bottom

```bash
bin/browse eval --no-wait 'document.querySelector("#bbx-chat-scroll-latest").click(), "clicked"'
sleep 1.2
bin/browse eval --no-wait '(()=>{const s=document.querySelector("[data-testid=chat-scroller]");return Math.round(s.scrollHeight-s.scrollTop-s.clientHeight);})()'
```

Mid-stream the click lands at the bottom and the *continuing* growth pushes it
away again — a small `fb` and a button that comes back is the model working, not
a regression. After the stream ends it must be ~0.

### Opening a thread lands at the bottom

```bash
bin/browse open "/chat?session=<session-with-history>"
sleep 3
bin/browse eval '(()=>{const s=document.querySelector("[data-testid=chat-scroller]");return JSON.stringify({fb:Math.round(s.scrollHeight-s.scrollTop-s.clientHeight),sh:s.scrollHeight,btn:!!document.querySelector("#bbx-chat-scroll-latest")});})()'
# expect fb ~0 and btn:false on a 30 000px transcript
```

This is the check that catches an open-phase that ends too early: the caller
reports "history is in the DOM" from an effect that runs *before* the
ResizeObserver cycle which measures it, so the hold lapses on a timer. A thread
that lands at the top means the hold ended before the first content cycle.

### Opening a thread whose last turn carries images

The boxholder's 2026-08-26 report: with images in the transcript the page
opened above the bottom (web and iOS). Assistant images and user-image thumbnails use natural proportions and
can gain height when decoded. Use a
session whose final reply embeds several images, and
open it **cold** (a hard reload, so the images are fetched, not served from
the memory cache):

```bash
bin/browse open "/chat?session=<session-with-images-in-the-last-reply>"
sleep 4
bin/browse eval '(()=>{const s=document.querySelector("[data-testid=chat-scroller]");const box=s.getBoundingClientRect();const imgs=[...s.querySelectorAll("img")];const pending=imgs.filter(i=>{const r=i.getBoundingClientRect();return !i.complete&&(i.loading!=="lazy"||(r.bottom>=box.top&&r.top<=box.bottom));});return JSON.stringify({imgs:imgs.length,pendingVisibleOrEager:pending.length,fb:Math.round(s.scrollHeight-s.scrollTop-s.clientHeight),btn:!!document.querySelector("#bbx-chat-scroll-latest")});})()'
# expect pendingVisibleOrEager === 0, fb ~0, btn:false; far-offscreen lazy images may remain unloaded
```

For a known-good fixture, also verify that the expected visible images decoded
successfully (`naturalWidth > 0`); a failure placeholder is not a successful
load. Cold runs require confirmed network fetches, using disabled cache or
fresh fixture URLs. Record the request evidence rather than assuming a
navigation was cold.

The harness scenario for this is `open-thread-late-image-at-bottom`.

### Content loading above must not shift the view

The regression for async-resizing embeds and for "load older". Scroll to the
middle, let the anchor capture, insert a tall block **above** the viewport, and
measure a visible element's shift — must be 0.

```bash
bin/browse eval --no-wait '(()=>{const s=document.querySelector("[data-testid=chat-scroller]");const c=s.querySelector(".max-w-5xl");s.scrollTop=Math.round((s.scrollHeight-s.clientHeight)*0.5);return new Promise(res=>setTimeout(()=>{const scTop=s.getBoundingClientRect().top;const items=[...c.querySelectorAll("[data-role]")];let ref=null;for(const ch of items){if(ch.getBoundingClientRect().top>scTop+80){ref=ch;break;}}const before=ref.getBoundingClientRect().top-scTop;let target=null;for(const ch of items){if(ch.getBoundingClientRect().bottom<scTop-10)target=ch;}const sp=document.createElement("div");sp.style.height="300px";target.parentElement.insertBefore(sp,target);requestAnimationFrame(()=>requestAnimationFrame(()=>{const after=ref.getBoundingClientRect().top-scTop;sp.remove();res(JSON.stringify({shift:Math.round(after-before)}));}));},400));})()'
# expect {shift:0}
```

Real "load older" is the same branch with a captured gap: click
`#bbx-chat-load-older` while scrolled up, and a reference element's shift must be
0 while the scroll-to-bottom button stays **unaccented** — old history prepended
above the viewport is not new content below the reader.

### Mobile composer path (< 640px)

The narrow composer is a different set of controls; a send through it must
anchor identically.

```bash
bin/browse set viewport 390 844
bin/browse open "/chat?session=new"
bin/browse click bbx-composer-keyboard
bin/browse fill bbx-composer-input-mobile "/fakestream 300 30 40"
bin/browse click bbx-composer-send-mobile
# then the send-anchoring assertion above: userTop must be 0
bin/browse set viewport 1280 800
```

### Real-turn finalize (no flash)

The sharpest instrument here is a MutationObserver on the content wrapper, not a
scroll sample — the failure mode is a *content collapse*, and the scroll jump is
downstream of it.

```bash
bin/browse eval '(()=>{const s=document.querySelector("[data-testid=chat-scroller]");const c=s.querySelector(".max-w-5xl");window.__m=[];new MutationObserver(rs=>{let a=0,r=0;for(const x of rs){a+=x.addedNodes.length;r+=x.removedNodes.length;}window.__m.push([Math.round(performance.now()),`+${a}-${r}`,c.children.length,s.scrollHeight,Math.round(s.scrollTop)]);}).observe(c,{childList:true,subtree:true});return "watching";})()'
# send a real message, wait for it to finish, then:
bin/browse eval 'JSON.stringify(window.__m)'
```

Finalize must not briefly remove the assistant turn and restore it after the
history request. That transient collapse is the regression
`machine.chat-machine-finalize.test.ts` guards. The send spacer remains after completion; a short reply must leave the sent
message at the top. Scrolling upward consumes only spacer below the viewport.
A height decrease by itself is not proof of a content-collapse bug.

### Reproduction scripts

Three scripts drive the real app for the cases the procedure above checks by
hand. Each exits 0 on success, 1 on the assertion it exists for, and 2 on a
setup or cleanup error; run them against a disposable conversation and keep
frontend source stable while they run, since HMR replaces nodes and restarts
requests.

- `node --import tsx beebox/src/scripts/chat-scroll-repro.ts '/chat?session=TEST_SESSION' scratch/scroll-repro`
  sends an eight-line `/fakestream` message three times through the desktop
  composer and asserts the last user message is within 2 px of the scroller
  top; `SCROLL_REPRO_TRACE=0` runs the control without observation.
- `node --import tsx beebox/src/scripts/chat-scroll-resize-repro.ts '/chat?session=TEST_SESSION'`
  grows the composer while reading, both at the bottom and 200 px above it,
  and asserts the reading position holds.
- `node --import tsx beebox/src/scripts/chat-scroll-lazy-image-repro.ts` serves a
  held image above and below a reading marker and asserts zero marker drift.

The 2026-09-04 runs and what they established are in
[the investigation report](../reports/chat-scroll-investigation-2026-09-04.md).

## Inline images and lazy loading

Image-bearing conversations are required fixtures for scroll verification,
including the simulator and physical-device passes. A text-only `/fakestream`
run does not cover them. Exercise the actual rendering paths separately:

- Assistant Markdown images, both in a paragraph and in an image-only
  paragraph: `ChatInlineImage` / `ChatImage` in `markdown-rendering.tsx` use
  `Image size="chat"`, using natural proportions with a 70vh maximum height
  and loading eagerly.
- User-message image content blocks: `MessageImage` in `user-entry-content.tsx`
  uses `Image size="sm" loading="lazy"`. Its maximum dimensions do not reserve
  the image's intrinsic height before decode. Use real attachment/content-block
  messages; a Markdown image pasted into user text is not this path.
- Embedded image cards use `FileView`; record that path separately instead of
  assuming every image is an ordinary Markdown `<img>`.

Use landscape and portrait images, several images in one turn, and enough
history to put images well above and below the initial viewport. For each
case below, record an identifiable visible text marker's screen position,
composer/scroller height, scroll position, image request start/completion,
`complete`, `naturalWidth`, and rendered image dimensions. Compare warm-cache
and cold-cache runs. Reset/reload between fixtures so failure caching from a
previous case does not hide a request.

| Case | Procedure and evidence |
| --- | --- |
| Open image-bearing history | Cold-open a conversation ending in images. Capture initial layout, each decode, and the settled bottom position; a correct final position alone does not rule out transient jumps. Repeat warm. |
| Delayed eager image | Delay an image response while its frame is visible; release it while typing, while reading above, and during streaming. Measure text displacement and whether the reserved assistant frame changes height. |
| Lazy image enters view | Start with a user image far offscreen. Verify **no request yet**, scroll toward it until the request actually begins, then capture decode and nearby text movement. `loading="lazy"` alone does not prove deferred loading; browser preload distances vary. |
| Lazy completion during a gesture | Delay a requested user image, move the viewport so it is above the text being read, then release it during a scroll/fling. Check for reversal or a jump; repeat with the keyboard open/closed on the simulator and device. |
| Several images / finalize | Deliver images in a different order from their transcript order; finish the real assistant turn while an image is pending. Check image/turn node replacement and placeholder/frame collapse across authoritative history refresh. |
| Missing image | Return 404 and wait at least 12 seconds. The failure placeholder should remain stable and there must be no timed `imageRetry` requests or repeated placeholder/image swaps. Repeat after a Markdown rerender. |
| Changed image / proxy fallback | For assistant box images, change the underlying file and confirm the file-change versioned URL can load after an earlier failure. Record the short failure placeholder expanding back to natural image proportions, with the reading marker above and below it. Separately test an external image's one-time proxy fallback, including a failing proxy. |

The timed missing-image retry hook was removed in this workstream. A missing
URL now stays failed rather than periodically attempting the same resource.
The existing assistant file-change versioning and external proxy fallback are
separate mechanisms and remain. These checks do not claim that a newly created
file must recover without a new URL or a file-change event.

The native simulator is useful for keyboard/layout reproduction, but cannot
replace a physical-device momentum/rubber-band pass. Its native composer is
outside the DOM: a zero/missing web-composer measurement is not a native
composer-height measurement; pair DOM traces with a simulator recording.

## The on-device trace

When scroll behavior misbehaves somewhere `bin/browse` can't reach (a real
iPhone, a prod-only condition), type `/scrolldebug` in the composer to toggle a
flag-gated trace of the controller (`lib/scroll-diagnostics.ts`): every scroll
event with its geometry, every reconcile cycle with its `decideReconcile` action
and measured anchor delta, and every programmatic write. Reproduce for ~20–30s,
toggle again to flush; batches land in the box's `client-debug.log` tagged
`[scroll-trace]` (numbers only — safe to quote).

Reading one: `write` events are the controller acting, and under this model they
are rare and each should be explainable by a user action or a resize
compensation — a stream of them is the bug. `sh` dips in `reconcile` events are
content collapses. Protocol for running a round with the boxholder: the
`field-probe` skill.

### Reading the expanded trace

`react-commit` records development React Profiler callbacks for `chat-root`
(the ChatView subtree), `message-list`, and `composer`. The outer callback
also fires for commits in descendants; it does not mean InteractiveChat itself
rendered. Count callbacks per ID within the capture; `actualMs` is React's
render-duration estimate, not browser layout/paint time. A callback does not
prove a DOM mutation. The native SwiftUI composer is outside these boundaries.
Production does not mount React Profilers; disabled development traces leave
only the Profiler's early-return callback unless a subscriber is attached.
Like controller events, React commits are available to a subscribe-only client;
enabling additionally sends them through the bounded log transport.

The isolated `real-images-around-reading-marker` scenario uses real lazy
`img` nodes with controlled SVG sources and asserts image placement above and
below the reading marker. A scenario that completes an image must wait 400 ms
after the user drag, because the sampler ignores movement for 350 ms after
input. Data URLs do not establish network lazy-load deferral or delayed server
timing; those cases remain in the real-chat matrix above.

When enabled through the dev API, a read-only observer samples geometry on animation frames and
emits changed samples (plus frame gaps over 50 ms). `frame` includes composer
height/position, scroller geometry, visual viewport geometry, page scroll,
last user-message position, live-turn/spacer heights, and a fixed reading
marker's position. Presence flags distinguish missing elements from a true
zero position; only compare offsets whose presence flag is true.
`reading-anchor` identifies marker replacement with a
numeric generation; do not compare positions across generations. It prefers
paragraphs/code blocks, falls back to message wrappers, and resets on a new
wheel/touch gesture. It is a geometric marker, not eye tracking.

`interaction` records input/focus/touch/wheel event kinds without text or key
values. `image` records captured load/error events inside the transcript with
an image-node number, the lazy-loading hint, intrinsic dimensions and current
rendered geometry; it includes no URL or alt text. This marks completion, not
request start: use the browser's request evidence to establish lazy deferral.
`dom` counts additions, removals, and text-node updates; it does not
identify React renders or prove a remount. `scroller-node` records replacement
of the scroll element. `ease-write`, `ease-interrupted`, and `ease-stop` cover
the send animation's writes and cancellation, previously absent from the
controller trace. `ease-write.want` is the requested position, `to` is the
actual position read after the write, and `max` exposes clamping limits.
Animation-frame sampling is not proof of which frames were
actually painted; use recordings when assessing visible jitter.

In dev builds, `window.__bbxScrollTrace.enable(boolean)` and
`window.__bbxScrollTrace.subscribe(callbackOrNull)` expose the **live** module.
Use this seam instead of dynamically importing a bare Vite module URL, which
can create a second diagnostics singleton after HMR. Subscription is exclusive
(also used by the isolated harness); detach after a capture. Disabling removes
the DOM observer and frame loop. HMR disposes those resources too. The normal
`/scrolldebug` toggle retains lightweight controller-only tracing in production.
In development builds, including a simulator paired to the worktree, it also
enables DOM observation; the session flag restores observation after reload.
Every event carries an ephemeral `traceId` for its module instance. Separate
concurrent clients and HMR generations by this ID before comparing timelines;
it identifies neither the conversation nor the device. Geometry sampling can
affect timing; always compare a failing sequence with observation disabled.

## Device-only checklist

- **Keyboard:** focus the composer; it must stay above the on-screen keyboard
  (`.h-app` tracks `visualViewport`), and a list that was at the bottom must
  still be at the bottom after the keyboard opens and closes (rule 4's
  scroller-resize branch retains the bottom only if already there; reading
  above it should remain steady).
- **Send spacer:** after sending, the user message must sit at the top of the
  visible area with the reply growing below it — including for a one-line reply,
  which is what the last-turn `min-height` buys.
- **Momentum fling:** flick-scroll up during streaming — must not fight the
  finger or snap back. The harness's `momentum-fling-no-touchmove` scenario
  models it (scroll events with no input events, with an above-viewport reflow
  landing mid-fling), but only a real fling proves it.
- **Rubber-band:** overscroll at top/bottom must not scroll the page behind
  (`overscroll-behavior: contain`, iOS 16+).
- **Retina:** confirm "at the bottom" still registers at `devicePixelRatio` 2
  (the 24px margin should absorb sub-pixel rounding).
