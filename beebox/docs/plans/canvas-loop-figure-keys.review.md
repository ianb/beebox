# Plan review — canvas-loop figure keys

Cross-model plan review, codex gpt-6-sol (plan mode). Raw answers are in the session scratch; this file records the adjudication.

## Round 1

| # | Finding | Verdict | Change |
|---|---|---|---|
| 1 | Replay enforcement of `keys` breaks existing events files; a `msg.key` source scan cannot tell what reaches the browser | Accepted | Replay delivers every key and warns per undeclared key (`undeclaredKeyEvents`); source scan dropped |
| 2 | A document-wide listener recreates hidden state (Tab to the Pause button keeps the ring lit while keys go nowhere); the chat scroll tracker counts kept keys; the box wrapper forwards `engage` | Accepted | DOM focus on the canvas is the mechanism, made visible; no registry; tracker skips `defaultPrevented`; wrapper drops `engage`. The reviewer's "human decision" on whole-page engagement: already agreed in the discussion and recorded in the originating issue |
| 3 | Re-applying the claim on keyup can leave a key held (Ctrl pressed mid-hold; Shift released first) | Accepted | Releases paired by `code` from a record of accepted downs |
| 4 | A box figure's factory literal omits a named `keys` export | Accepted, different remedy | The box view passes the named export to the wrapper, which fills `module.keys`; one place to write it |
| 5 | A failed figure keeps claiming keys | Accepted | `stopped` → blur, state `none`; recovery returns to `wants` without refocus |
| 6 | The 0.5 threshold can never be met by a canvas taller than the window; start order undefined | Accepted | Fraction over `min(canvas, viewport)`, threshold one third; `pageStart` after the first frame and first visibility report |
| 7 | React and the playground do not use `buildShell` | Accepted | The controller builds the chip after a host-given element; React threads `keys` |
| 8 | A timed fade can hide "Esc to leave" and reflow | Accepted | No timer; one-line chip with ellipsis; `aria-describedby` |
| 9 | `Control`/`Meta` accepted but never deliverable; case-insensitive letters surprise `bounce` | Accepted | Exact `key` matching; Control/Meta rejected; composed text input moved to NOT in scope |
| 10 | Caller and "only key path" claims too broad | Accepted | Claims narrowed; `wireInput` signature unchanged; `Runtime.key` named as the unfiltered programmatic entry |

## Round 2

Round-1 fixes: 1, 3, 9 adequate; 4, 10 adequate with notes; 2, 5, 6, 7, 8 partial. All residuals adopted:

| # | Finding | Verdict | Change |
|---|---|---|---|
| 1 | Tab would engage an all-keys figure, against the issue's explicit activation | Accepted | Tab focuses without arming; Enter or a press arms; Esc disarms and keeps focus |
| 2 | `pageStart` can steal focus after the person acted; playground `#select` serves both first load and later switches | Accepted | One-shot, cancelled by `userActed`; playground uses `"page"` only for its first sketch |
| 3 | Ring and claim can disagree on visibility; the fraction needs a defined observer | Accepted | One derived state for both; observer with thresholds every 0.05 computing the fraction per report |
| 4 | Window or tab switch with a key held; stopped canvas stays a tab stop | Accepted | `windowBlur`/`hidden` release held keys; `stopped` drops held keys and removes the tab stop |
| 5 | The chip can hide the entry or exit cue | Accepted | Two parts: ellipsized hint, fixed cue ("Click to use keys", "Enter to start", "Keys on", "Esc to leave") |
| 6 | Walk sketch also uses `a`/`d`; courseware migrated after the switch; music box unaccounted | Accepted | Declares the four actual keys; courseware exports added before landing (unknown exports are ignored today); music boxes were untracked gallery experiments |
| 7 | Playground and React bypass `coerceModule`; two box declarations can disagree | Accepted | `attachSketch` validates; the named export is authoritative and a differing literal is an error |
| 8 | Helper needs the headless entry; `wireInput` behaviour change implicit | Accepted | Re-exported from `exports/headless.ts`; the `wireInput` change is stated and logged in the CHANGELOG |

Stopped at two rounds per the brief. No human decision remains from the review.

## Implementation review (diff), codex gpt-6-sol

### Round 1

All ten findings accepted and fixed (commit d916f71f3):

| # | Finding | Fix |
|---|---|---|
| 1 | A slow live figure steals focus after the person tabbed away during the device start | `watchActed` from attach start cancels the page start |
| 2 | A reused React canvas keeps the engaged ring after swapping to a keyless sketch | teardown blurs and clears engagement's attributes |
| 3 | A held key stays down across GPU recovery | a stop releases held keys into the runtime queue |
| 4 | The observer's area thresholds can miss the height cutoff | an exact cutoff threshold, rebuilt on resize |
| 5 | Ctrl/Meta+Enter starts an all-keys figure | modifiers checked first; a repeated Enter is ignored |
| 6 | A press on a stopped figure re-engages it on recovery | presses ignored while stopped; no tabindex |
| 7 | Keys only in a box factory literal bypass the named export; JSON order compare | literal-only keys are an error; compare by key set and hint |
| 8 | Replay is silent about Esc under `use: "all"` | site keys warn in replay |
| 9 | The dim chip is unreadable on the dark live page | dark ink for the live page |
| 10 | The tracked React demo is stale | rebuilt |

### Round 2 (verification)

Seven held; 2, 4 and 7 partial; three fresh findings. All fixed:

- 2: a queued observer entry after teardown re-marked the canvas: `send` ignores events after teardown.
- 4: a canvas clipped sideways crosses the height cutoff at a smaller area share: thresholds every 2% plus the exact cutoff. Residual: the cutoff can be detected up to 2% of the area late for such a canvas.
- 7: `[1]` compared equal to `["1"]`: entries compare as JSON.
- Fresh: clearing a keyless canvas removed a host's own `aria-describedby` and tabindex: only engagement's own marks are cleared.
- Fresh: a failed start left the page-start watcher attached: stopped on failure.
- Fresh: the shared dark-mode chip ink made light embeds unreadable: the dark ink moved to the live page's own dark-mode CSS.

Stopped at two rounds, per the cross-model skill's verify-only rule after round 2.

## Restyle verification (diff), codex gpt-6-sol

Verify-only round on the overlay restyle:
- Brackets, pill, reduced motion, hint corner, `v.control` stacking, coordinates and the fact's fidelity: met.
- Alignment could drift in the React figure and the playground when the canvas moves without resizing: the overlay now re-places on window resize as well as canvas resize. Residual: a host reflow that moves the canvas with no resize of either is not seen until the next state change.
- The waiting pill takes hover over its own small area, not only the press: kept, since the spec lets the pill engage.
- The box maps only the engaged colour to its focus ring; the waiting brackets and the pill keep canvas-loop's defaults because they sit on the canvas, whose colours the theme does not know: kept.
