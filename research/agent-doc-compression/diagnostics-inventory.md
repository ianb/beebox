# canvas-loop: which rules a diagnostic can teach

Snapshot 2026-11-22. Sources: `canvas-loop/TEA.md` (T), `canvas-loop/BRUSHES.md` (B), the canvas-loop source, and the head-to-head builds in `~/src/workstream-exhibits/canvas-brushes/head-to-head/builds/*/canvas-loop*/` (8 sketches: worksheet x2, fourier, physics x2, character, dusk, plus a preflight).

Caveats on "Seen":
- The builds ran before the same-drawing (idle and static-redraw) warnings existed. "Seen" for those means the mistake was present, not that a warning fired.
- The only warning in any build log is one `slow frame 5` cost warning in the dusk run (effects texel reads).
- Agents saw type errors in two builds (fourier "two type errors", worksheet "type error" in render 1). The REPORTs do not say which rule.
- Headless "fires" below means `cli run`. "Browser" means development figures only (playground, live page, `costWarnings: true`); a published figure says nothing (B:593).

| Rule or mistake (source) | Seen | Surfaced now | Could surface | Cost |
| --- | --- | --- | --- | --- |
| Static art rebuilt every frame instead of in `v.picture` (T:1076, B:477) | Yes. 7 of 8 builds use no picture; judges scored worksheet 1/5, physics 2-3/5, fourier 2/5, character 3/5 mainly for this. Only dusk used pictures (5/5). | `SameDrawingWatch`, "large parts stayed the same for 60 redraws" (`src/scene/same-drawing.ts`). Headless and browser dev figures. Needs 60 redraws, so a short events file never sees it. | Already runtime-detectable. Gap: a run under 60 frames, and parts under 400 weight (small scenes stay silent, the judge's complaint was cheap-per-frame waste). Lower the threshold or add a one-line end-of-run summary. | small |
| Every `tick` returns a new model, so idle scenes redraw (T:1071) | Yes. All 8 builds (judge: "every tick returns a new model"). | Same watch, "returned the same drawing for 60 redraws" (idle warning). Headless and browser dev. | Runtime-detectable now. Gap: same as above (60-frame window, and `cli run` default frame count). Could name the model field that changes (diff `model` between ticks). | small |
| Clip to a complex outline is slow (T:1081) | Not seen | Cost warning, "clip edge tests" counter (B:577). Headless; browser dev. | Runtime-detectable now. | none |
| Effects on many shapes (a layer each) (B:279-287) | Not seen as a warning. Dusk fired one `slow frame` effect-texel warning. | Cost warning, effect passes and texel reads. Headless and browser dev. | Runtime-detectable now. | none |
| Pictures: body reads a value not in `deps` (T:491, T:472) | Not seen | Stale-version check (`picture-calls.ts:53`), names the picture and first difference. Headless only (it re-records). | Runtime-detectable now. A static lint cannot see which values the body reads. | none |
| Pictures: `deps` change every frame, or a key made new each frame (T:493, B:584) | Not seen | `every <key>` warning (`picture-calls.ts:42`); more than 400 keys warns once. Headless. | Runtime-detectable now. | none |
| Picture grown through `deps` in many steps (B:505-511) | Not seen | Partly: new-picture cost shows in cost warnings and `--timing`. | Runtime-detectable: warn when a key records more than N versions in a run. Docs say "8 levels, not 100". | small |
| One draw call per leaf; use one `v.path` per colour (B:512) | Not seen (dusk and character use few marks per frame) | Cost warning on brushed strokes and dab pixels only | Runtime-detectable: warn when a frame holds many tiny same-style shapes. | medium |
| Drawing node made and not returned (T:177, T:388) | Not seen | Warn with line (`warn: v.circle made a drawing that was not returned`). Headless (testing mode). Browser: not stated. | Runtime-detectable now. | none |
| `draw` has no `return` (T:176) | Not seen | Type error before the run (`cli run`), `RemovedCallError` with `--no-typecheck`. Headless. | Better message exists. | none |
| Node kept across frames (T:178) | Not seen | Error "made in an earlier frame; make it again in draw, or record it as a picture" | Already a good error. | none |
| `count && v.rect()` with 0 (T:179) | Not seen | Type error; runtime "a child must be a drawing". Headless typecheck. | Already surfaced. | none |
| Old body-function form `v.group(opts, () => ...)` (T:180) | Not seen | Type error and `RemovedCallError` naming the fix | Already surfaced. | none |
| Removed calls `v.ctx`, `v.cache`, `v.sprite` (T:664) | Not seen | `RemovedCallError` naming the replacement | Already surfaced. | none |
| Mutate the model (T:41, T:1091) | Not seen | Deep-freeze throws at the line (headless); lint `tea/no-model-mutation`. Browser freeze: not confirmed. | Already surfaced. Confirm the browser freezes too. | small |
| Module-level `let` or state (T:1090) | Dusk: `const R = rng(7)` at module level holds a mutable closure and feeds `STARS`, `RIPPLES`; deterministic, but the lint passes it. | Lint `tea/no-module-state` (`const` allowed). | Statically detectable: flag a module `const` initialised by a call to a stateful closure. Marginal; the sketch is correct. | small |
| Side effect in `draw`: assigning `globalThis.__targets` (T:42-46, T:115) | Yes. 7 builds assign a global inside `draw`. The brief required it, so harness-induced; judges flagged "replaces the global harness callback every draw". | None. Guards cover `Math.random`, `Date.now`, `performance.now`, async (`guards.ts`). | Statically detectable: lint rule on assignment to `globalThis`/`window` inside `update`/`draw`. Runtime: freeze `globalThis` property additions in guard mode. | small |
| `Math.random`, `Date.now`, `performance.now` in sketch (T:43) | Not seen | Throws naming `u.random()` or the tick. Headless guards. Lint has no rule. | Statically detectable (lint) so browser-only authors see it too. Browser behaviour unconfirmed. | small |
| `async` / `await` / Promise (T:1095) | Not seen | Lint `tea/no-async-sketch`; runtime `assertSync`. Headless. Gap: an async function the sketch starts and does not return (guards.ts header). | Statically detectable. | none |
| Import outside the allowed modules (T:18, T:1100) | Not seen | Lint `no-restricted-imports` on `*-tea.ts` | Already surfaced. | none |
| Exhaustive `switch (msg.type)`, no `default` (T:71, T:1099) | Not seen (no `default:` in any build) | Type-aware lint `switch-exhaustiveness-check`. Not in the plugin's `recommended` (plugin.ts header). | Statically detectable. Move into `recommended`, or a runtime throw on an unhandled `msg.type`. | small |
| Sketch not named `*-tea.ts`, so lint skips it (T:13) | Not seen | None | Better error: `cli run` warns when a sketch exports the TEA contract but its name does not match. | small |
| `update` and `draw` signatures and `max-params` comment (T:57) | Not seen | Lint `max-params` error; typecheck of exports (T:49) | Already surfaced. Error text could print the exact comment. | small |
| Undeclared param read (T:1043, guards.ts) | Not seen | Error naming the declared params. Headless. `mountSketch` warns and falls back (param-validate.ts). | Already surfaced. | none |
| Params declared without `as const satisfies ParamsDecl` (T:29, T:244) | Not seen (all sketches that declare params use it) | Type errors downstream (selects widen) | Better error message: hard; the failure shows as a type mismatch far away. | medium |
| Brush preset kept in a variable widens `preset` to `string` (T:215) | Not seen | Type error | Docs-only; the TS message does not hint the fix. | n/a |
| `circle` takes radius, not diameter (T:253) | Not seen (no wrong-sized circles in builds) | None | Docs-only: a wrong value is valid. A sketch review could flag a radius over half the canvas. | n/a |
| Unknown style key, negative weight, bad brush name, unparsable colour (T:234) | Not seen | Throws naming call and key. Headless and browser. | Already surfaced. | none |
| Shape or text off the canvas on every frame (T:236) | Not seen | End-of-run warning with line. Headless. | Already surfaced. | none |
| Overlapping texts (T:312) | Not seen | Warn once per pair with line, up to ten pairs (`text-checks.ts`). Headless. | Already surfaced. Browser: not stated. | none |
| Font family with no generic fallback (T:307) | Not seen | Warn (`text-checks.ts:153`). Headless. | Already surfaced. | none |
| Glyph missing in headless font; sub/superscript digits (T:318) | Not seen | Warn with line. Headless only. | Already surfaced; headless only is correct. | none |
| Text run with `\n`, `wrap: true`, sub plus sup (T:344) | Not seen | Throws at the call | Already surfaced. | none |
| Styled text cannot wrap (T:342) | Yes. Worksheet hand-wrote run layout (`sketch-tea.ts:199-204`). Filed as an issue. | None | Capability gap, not a diagnostic. Better error: a run list given `w` is silently one line (T:342); warn when a run text with `w` overflows. | small |
| No reflow; one fixed size (issue) | Yes. Worksheet scaled down at 600 px. | None | Docs-only (host HTML around `mountSketch`) plus capability index entry. | n/a |
| Using `v.measure`/`textBounds` result without returning (T:388) | Not seen | Unreturned-node warning | Already surfaced. | none |
| A component returning a list is two layout items (T:416) | Not seen | None | Docs-only; the symptom is a gap, not an error. | n/a |
| Draw child at (0,0) inside a row or column (T:394) | Not seen (no row or column used in builds; hand-placed instead) | None | Docs-only. | n/a |
| Ring or stroke-only shape misses clicks in its hole (T:608) | Not seen | None | Runtime-detectable: with `--scene`, a named stroke-only closed shape warns. Medium false-positive risk. | medium |
| Named text under a pan blocks / only named drawings take hits (T:610) | Not seen | None | Docs-only. | n/a |
| `v.clip`/`v.mask` take no `name` (T:616) | Not seen | Type error (no such option) | Better message at the existing type error. | small |
| Hit target under about 40 px (T:90, T:612) | Not seen | None | Runtime-detectable: warn on a named, hit-tested node with a box under 40 px on a touch run. Needs a rule for decorative names. | medium |
| Hover state not cleared on `mouseleave` (T:94) | Not seen | None | Docs-only: needs sketch intent. | n/a |
| Key repeat: held Space fires repeated `keydown` (T:84, no `repeat` field) | Yes. Physics runs wrote a latch (`spaceHeld`, restart guard) and spent rounds on it; judges noted held Space still fires a later action in one build. | None | Capability gap: add `repeat: boolean` to `keydown`. Then a diagnostic is moot. | small |
| `draw` reads clock or module value (T:115) | Not seen | None | Statically detectable (lint: `draw` reads a module `let`; `no-module-state` already blocks the `let`). Browser stale-draw is unreachable once the lint passes. | none |
| Animate by changing the model on `tick`, durations in seconds (T:673) | Not seen. Per-step physics used a clamped `dt` (physics:195) correctly. | None | Docs-only. `--fps 30` mismatch shows only as slow motion. | n/a |
| Hand-written helper that exists in `/motion`, `/random`, `/geometry`, `/color` | Yes. Dusk wrote its own `rng` (`sketch-tea.ts:170`) beside `/random.rng`; judges list `smoothstep`, `clamp`, polar points, palette mixing as hand-rolled. | None | Statically detectable (lint: a function body that matches a known helper, e.g. an LCG constant `1664525`). Brittle. Better: capability index. | medium |
| Bypass `sound`: own Web Audio chime (worksheet HTML, T:790) | Yes (worksheet HTML, `main.ts`; opened an `AudioContext` per Check). Cause: host button outside the figure cannot unlock sound; issue closed. | None | Docs and capability gap; a lint on `new AudioContext` in a sketch is possible but the HTML host is legitimate. | small |
| Sound: per-event rules, no square tones, `error` once (T:795-818) | Not seen | Voice budget drops voices silently (T:909) | Runtime-detectable: warn when the voice budget drops a voice. Style rules are docs-only. | small |
| Note outside C0-C9 (T:843) | Not seen | Throws | Already surfaced. | none |
| Image: undeclared name, over limits, EXIF, animated AVIF (T:531-568) | Not seen | Errors naming the import or image, before `init` | Already surfaced. | none |
| Faint marks under 8% opacity (B:442-450) | Not seen | Warn with line. Headless only. | Already surfaced. | none |
| Shader: changing `code` text, loop cap, forbidden syntax (B:312-320) | Not seen | Warn naming the group; compile error with line | Already surfaced. | none |
| Lit group with no light; light outside a lit group (B:415) | Not seen | Warn | Already surfaced. | none |
| Effect under skew or non-uniform rotated scale (B:277) | Not seen | Error | Already surfaced. | none |
| Blur over limit (B:278, B:622) | Not seen | Clamp plus a warn once | Already surfaced. | none |
| Brushed marks "boil" when points move; pin with `gesture.seed` (B:528) | Not seen as a complaint. | None | Docs-only: a taste choice. Capability index entry. | n/a |
| Tab order of `v.control` follows call order (issue) | Yes. Worksheet agent found it in source. | None | Docs-only (one line); a diagnostic is not natural. | n/a |
| Per-frame cost scales with history (fourier: 582 evaluations a frame at 80 terms) | Yes. Judge 2/5. | `--timing` shows draw ms; no attribution | Runtime-detectable: warn on `draw` CPU time over budget with the top function. Large; JS profiling per frame. | large |
| Sketch loops idle after the run's events end (issue `examples-keep-ticking-when-idle`) | Yes. 6 gallery examples. | Idle warning fires on them | Already surfaced; the examples still teach the pattern. | small |

## Top candidates

Seen in the builds and cheap to surface.

1. **Idle and static redraw reach short runs.** The most common mistake (all 8 builds). The warning exists but needs 60 redraws and 400 weight. Add an end-of-run summary at any length ("N of M ticks returned a model that drew the same picture; return the same model"), and lower the weight bar. Small.
2. **Name the model field that keeps changing.** When the idle warning fires, diff the model between the last ticks and print the field (`t`, `frame`, an unsnapped ease). Turns "return the same model" into a fix. Small.
3. **Side effects in `draw` (`globalThis.x =`).** 7 builds. A lint rule, or a guard that throws on a new global property while `draw` runs. The harness caused it here, but real agents will write it. Small.
4. **Voice budget drops a voice silently.** Not seen, but a one-line warning. Small.
5. **Hand-rolled helpers.** Dusk wrote `rng`; judges listed more. A lint is brittle. The better fix is a capability index (below). Medium.
6. **Key repeat.** Add `repeat` to the `keydown` Msg. Small. Removes a recurring workaround.
7. **Unhandled `msg.type`.** Move `switch-exhaustiveness-check` into the plugin's `recommended`. Small.

## Docs-only rules

These stay in the core doc or topic files. Marked **core** where the model's natural default is wrong.

- **core** State lives only in the model; `draw` returns the drawing; capabilities are injected (T:5, T:39-46). The default (a mutable class, module state, canvas-style statements) is wrong. Typecheck and lint catch most of it, but the shape must be known first.
- **core** `draw` is called only when the model changes in a browser, so ticking a clock into the model forces a redraw (T:115, T:1071). The default (store time every frame) is wrong, and was the top mistake.
- **core** Static art goes in `v.picture` with `deps` (T:476). Default (rebuild everything each frame, as in p5) is wrong. Warnings fire late, so the doc must lead with it.
- **core** `circle`, `ellipse`, `arc` take radii (T:253). p5 default is diameter. A wrong value is valid, so nothing fires.
- **core** `rect` and `roundRect` take top-left; `text` with `w` takes a left edge, not an anchor (T:293).
- **core** Time: `t` in seconds, durations in seconds, per-step physics stays per step (T:673).
- **core** Hits need a `name`; only named drawings take hits; a ring needs `fill: "transparent"` (T:608-616).
- Touch target size about 40 px (T:90). Needs intent.
- `mouseleave` clears hover (T:94).
- `v.row` and `v.column` children drawn at (0, 0); a list component is two items (T:394, T:416).
- Tab order follows `v.control` call order.
- Sound choice rules: what to sound, `error` once, avoid `square` (T:795-834).
- Brush "boil" and `gesture.seed` (B:528).
- Choosing grain, effects and brush look (B:72-260). Taste, not correctness.
- Embedding with `mountSketch` for reflow and HTML prose (T:1021-1065). Default (all-canvas worksheet via `cli page`) was wrong for the worksheet piece.
- Preset variable needs its `BrushPreset` type (T:215).

## Unknown unknowns

Agents did not ask for these, or wrote them by hand. They belong in a capability index with one line each and a link.

- `/random` (`rng`, `hash`, `noise1`): dusk wrote its own LCG.
- `/motion`: `smoothstep`, `clamp`, `lerp`, `spring`, `jiggle`, `hump`, `series`. Judges named hand-rolled easing in physics, worksheet, dusk.
- `/geometry` polar points, `twoBone`; `/color` mixing; CSS `color-mix` and `oklch` in strings (dusk and fourier did use `color-mix`).
- `/creature` (`gait`, `blink`, `breath`): character used it and judges credited it. Keep listed.
- `u.record`, `u.textBounds`, `u.scaleNote`, instruments (physics builds used the last).
- `v.toCanvas` (worksheet judge: hand-written seat rotation), `v.bounds`, `v.row` and `v.column`.
- `v.tween`, `v.noise` for flicker; `gesture.seed`.
- Wash, hatching, `mask`, groups with `effects` for painterly work (dusk found these; p5 and Pixi agents invented them).
- `v.pixels`, `v.image`, images import.
- `mountSketch` and controlled params for HTML pages around a figure; the figure's `inspect` handle.
- `--timing`, `--scene`, `--outline`, `cli diff`, `figure.surface.pictureCosts()`: tools for finding cost and names. The worksheet agent read `src/browser` for what the docs lacked.
- `activity` and `u.handled` (host events).
- Examples: `answer-box`, `creature`, `pendulum`, `paint`, `looks`, `shader`, `sound`. Agents that start from the nearest example read less prose (token-overhead issue, idea 3).
