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
