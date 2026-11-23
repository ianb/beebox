# canvas-loop head-to-head: D3, p5.js and PixiJS

Dated snapshot, 2026-11-22. Fresh agents (Claude Opus 5.5) built the same five small pieces in canvas-loop and in D3 7.9.2, p5.js 2.4.0 and PixiJS 8.23.0. One harness measured every build. A judge from the other model family (codex gpt-6-sol) ranked the results blind, then read the code. Plan and method: [`beebox/docs/implemented-plans/canvas-loop-head-to-head.md`](../../beebox/docs/implemented-plans/canvas-loop-head-to-head.md). Raw results, videos, stills, judge output and every build's source are outside the repo in `~/src/workstream-exhibits/canvas-brushes/head-to-head/` (`results/`, `judge/`, `judge-code/`, `builds/`).

## Summary

**Correction (2026-11-22, same day).** The first version of this page mislabelled its process figures. The "tokens" column was the size of the final context window, taken from `results/process.tsv`, not tokens processed. The issue on agent token overhead also called the transcripts' assistant lines "turns"; the lines are about 1.8 times the model requests. The Process table below now counts requests and tokens processed from the build transcripts (distinct `message.id`, usage summed per request). Final context is kept as its own column. The old "1.3–1.5×" figure is a final-context ratio and still holds as one; tokens processed and requests show a larger gap.

- **Every build finished and passed the same browser acceptance check.** 20 builds, no abandoned runs.
- **canvas-loop costs more on every piece**, including its home ground: 1.3–1.5× the final context (physics run 1: 2.1×), 1.4–2.7× the tokens processed and 1.1–2.1× the model requests (physics run 1: 6.5× and 3.8×; run 1 lost rounds to harness defects). On the simple pieces it also took longer. On the painterly scene it finished fastest, because p5.js and PixiJS had to invent watercolor.
- **Runtime does not separate the libraries.** Every build holds 60 fps at device ratio 2 on an M2 Pro.
- **Quality: the blind judge and the boxholder disagree.** The judge (from stills and motion sheets) ranked canvas-loop first on no piece and last on the worksheet and the dusk scene. On the dusk scene the boxholder, viewing the live pages, judged canvas-loop considerably better than p5.js and tied with or better than PixiJS. The judge's rankings are kept below as recorded; on dusk the boxholder's view is the one to act on.
- **Code reading: canvas-loop made three of five pieces easiest to build well** (physics, character, dusk): its input, clock, sound, gait and paint helpers replaced code the others wrote. D3 was easiest for the worksheet and Fourier.
- **canvas-loop's main gaps:** text and layout (no reflow, no wrapping of styled text), and builds that redraw static art every frame without any warning. Six issues filed (below).

## Pieces

| Piece | What it asks for | Systems |
|---|---|---|
| Worksheet | Wrapped explanation with emphasis, a number field, a seesaw diagram that updates, Check and Hint buttons, feedback text; tab order; reflow at 600 px | all four |
| Fourier | Epicycles drawing a star, a terms slider, the series plotted beside it | all four |
| Physics | Stacking blocks: dropper by pointer or arrows, click or Space to drop, score, round over, sound on landing | all four; canvas-loop and D3 twice |
| Character | A creature walking over uneven ground and obstacles, feet planted, reacting to clicks | canvas-loop, p5.js, PixiJS |
| Dusk | A watercolor landscape; dusk falls and lights come on | canvas-loop, p5.js, PixiJS |

All pieces are 900×600 CSS px. HTML and CSS were allowed for the worksheet in every system. Each agent got the same common brief ("read what you need, then get it built; stop when the checklist is met"), an 80-turn cap, and web access to its library's docs. canvas-loop agents also had canvas-loop's docs and headless renderer.

## Process

Per build, from the subagent transcripts. Requests are distinct model requests. Processed is input, cache-write, cache-read and output tokens summed over requests (cache reads are 90–98% of it, so a doc read early is paid for again on each later request). Context is the size of the final request, which is what `results/process.tsv` reported as "tokens". Wall time is from `process.tsv`.

The agents ran `cat TEA.md`, which Claude Code cut to a 2 KB preview, so no agent saw the whole file in one read; five of the seven canvas-loop builds then read the saved copy, and the worksheet builds read sections.

| Piece | canvas-loop | D3 | p5.js | PixiJS | canvas-loop ÷ others (requests · processed · context) |
|---|---|---|---|---|---|
| Worksheet | 34 req · 3.26M · 131k · 7.7 min | 20 · 1.38M · 87k · 4.8 min | 17 · 1.11M · 87k · 4.4 min | 20 · 1.31M · 81k · 4.2 min | 1.8 · 2.6 · 1.5 |
| Fourier | 25 req · 1.82M · 93k · 5.4 min | 12 · 0.67M · 67k · 3.9 min | 10 · 0.54M · 63k · 2.4 min | 14 · 0.81M · 70k · 4.3 min | 2.1 · 2.7 · 1.4 |
| Physics, run 1 | 74 req · 9.01M · 176k · 13.7 min ¹ | 17 · 1.17M · 86k · 5.3 min | 16 · 1.06M · 80k · 5.7 min | 26 · 1.89M · 90k · 7.0 min | 3.8 · 6.5 · 2.1 |
| Physics, run 2 | 28 req · 2.53M · 120k · 5.1 min | 19 · 1.29M · 84k · 4.2 min | — | — | 1.5 · 2.0 · 1.4 |
| Character | 30 req · 2.78M · 123k · 7.3 min | — | 20 · 1.40M · 85k · 6.5 min | 23 · 1.58M · 86k · 5.4 min | 1.4 · 1.9 · 1.4 |
| Dusk | 30 req · 3.26M · 142k · 7.8 min | — | 24 · 2.06M · 110k · 9.2 min | 31 · 2.68M · 109k · 11.0 min | 1.1 · 1.4 · 1.3 |

The ratio divides canvas-loop by the mean of the other libraries' builds of the same piece. The context column reproduces the page's earlier ratios (1.54, 1.40, 2.05, 1.40, 1.43, 1.29), which confirms what they measured.

¹ Physics run 1 lost rounds to two harness defects (an audio hook that missed canvas-loop's sound and a Space key sent as repeated keydowns). The repeat run is the fairer figure.

The gap is not only reading. The models already know D3, p5.js and PixiJS, and canvas-loop's docs must be read each time, but canvas-loop builds also made more requests, and each request pays again for everything read before it. Which docs the agents read, and how much of the gap each part explains, is not yet fully measured ([issue](../../issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md)).

## Completeness

The judge checked each brief's checklist against the stills and motion sheets. Every build met every item it could see, with these exceptions:

| Piece | Build | Item |
|---|---|---|
| Worksheet | canvas-loop | Not met: reflow at 600 px. The page scales down; lines do not rewrap. |
| Worksheet | canvas-loop | Partly: the Hint button's focus ring was not captured. |
| Fourier | PixiJS | Partly: continuous motion through slider changes. The plotted wave shows seams. |
| Fourier | D3 | Partly: at one term the visible trail still holds the old star. |

Items the material could not show (exact latency, sound per landing, 20 s of walking) were marked "cannot tell" for every build alike.

## Runtime

Median of 3 runs at device ratio 2, Chrome for Testing 149, ANGLE Metal, M2 Pro. Frame p50 is 16.7 ms for every build. Full table: `results/measurements.md`.

| Piece | Max frame (ms) by build | Dropped frames | Input-to-screen p50 (ms) |
|---|---|---|---|
| Worksheet | canvas-loop 92 · D3 92 · p5 108 · Pixi 108 | 5–6 each | canvas-loop 51 · D3 61 · p5 62 · Pixi 62 |
| Physics | canvas-loop 83/83 · D3 83/75 · p5 92 · Pixi 75 | 4–6 each | 47–60 for all |
| Fourier | canvas-loop 21 · D3 29 · p5 21 · Pixi 17 | 0–1 | 56–61 for all |
| Character | canvas-loop 92 · p5 100 · Pixi 117 | 5–6 each | Pixi 35 · p5 42 · canvas-loop 48 |
| Dusk | canvas-loop 25 · p5 17 · Pixi 17 | 0–1 | — |

The 75–117 ms max frame appears once per run in every build of the three pieces with input, so the harness or Chrome probably causes it (first gesture, audio start-up, or the viewport change); not confirmed. Latency is an upper bound with about 33 ms resolution.

## Quality (blind)

The judge scored finish, motion and clarity 1–5 from four stills and a 16-frame motion sheet per build, then ranked each piece. Source: `results/judge-quality-tranche{1,2}.md`.

| Piece | Ranking (best first) | canvas-loop's place |
|---|---|---|
| Worksheet | PixiJS > p5.js > D3 > canvas-loop | 4 of 4: scaled down at 600 px instead of reflowing |
| Fourier | p5.js > canvas-loop > D3 > PixiJS | 2 of 4: "the whole plot responds immediately while the tip keeps its place in the cycle" |
| Physics | p5.js > PixiJS > canvas-loop run 2 > D3 > canvas-loop run 1 = D3 run 2 | 3 and 5 of 6 |
| Character | p5.js > canvas-loop > PixiJS | 2 of 3: "makes foot placement and obstacle crossings easiest to follow" |
| Dusk | PixiJS > p5.js > canvas-loop | 3 of 3: "a more uniform surface texture"; "the coarse grain is similarly prominent across much of the image" |

**The boxholder's view.** After viewing the builds live (2026-11-22), on the dusk scene: "aesthetically canvas-loop outperformed p5 considerably, and maybe tied or better than pixijs. The judge was not correct on that. But that doesn't wildly change the results or anything." ("at least on dusk"). Likely reasons the judge differs: it saw four stills and a 16-frame sheet scaled to 360 px per frame, not the live piece at ratio 2, so brush and paper detail and the feel of motion were mostly lost; and one judge from one model family is a narrow sample. A future round should judge from full-size video or live pages.

**Blinding.** In tranche 1 the judge guessed every library correctly; canvas-loop stills were cropped to a different size, and its worksheet visibly scaled down. For tranche 2 every still in a piece was padded to the same size and the judge guessed 2 of 16 right. The tranche-2 rankings are the more trustworthy ones.

**Physics run-to-run spread.** The two canvas-loop runs placed 3rd and 5th, and the two D3 runs 4th and 5th. The spread within one library is as large as the spread between libraries, so one run per cell cannot rank libraries on quality. It can show where a library falls short of the checklist, as the worksheet did.

### Stills

Worksheet, after the right answer:
![Worksheet builds](worksheet.webp)

Physics, three blocks stacked:
![Physics builds](physics.webp)

Fourier, ten terms:
![Fourier builds](fourier.webp)

Character, reacting to a click:
![Character builds](character.webp)

Dusk, lights coming on:
![Dusk builds](dusk.webp)

## Worksheet rerun: canvas-loop inside an HTML page

The first worksheet confound (below) was tested directly. A harness template put a canvas-loop figure in an HTML page with `mountSketch`, and a fresh agent rebuilt the worksheet from it under the same brief: HTML for the prose, field and buttons, canvas-loop for the seesaw diagram. The five worksheets were then re-shuffled and judged blind again (`results/judge-quality-worksheet5.md`, `results/judge-code-worksheet5.md`).

| | canvas-loop (all canvas) | canvas-loop in HTML | D3 | p5.js | PixiJS |
|---|---|---|---|---|---|
| Requests · processed · time | 34 · 3.26M · 7.7 min | 28 · 2.24M · 5.1 min | 20 · 1.38M · 4.8 min | 17 · 1.11M · 4.4 min | 20 · 1.31M · 4.2 min |
| Reflow at 600 px | partly (scales down) | met | met | met | met |
| Input-to-screen p50 | 51 ms | 56 ms | 61 ms | 62 ms | 62 ms |
| Lines | 403 | 312 | 372 | 437 | 464 |
| Blind rank (of 5) | 5 | 4 | 2 | 3 | 1 |
| Code efficiency | 1 | 2 | 4 | 2 | 3 |

- **The HTML page closed the reflow gap** and cut the gap to the other three builds from 1.5× to 1.3× in final context, from 2.6× to 1.8× in tokens processed and from 1.8× to 1.5× in requests. The judge called the diagram "clear equations and useful feedback, with a more understated visual response."
- **The diagram still rebuilt static art every frame** (ground, pivot, plank), which kept its efficiency at 2 of 5. This is the idle-redraw issue again.
- **The agent wrote its chime with Web Audio** instead of canvas-loop's `sound`: the Check button is outside the figure, and canvas-loop unlocks sound only on input to the figure. The page also had to drive the diagram through the figure's debugging handle. Both are [canvas-loop-mountsketch-host-params](../../issues/closed/features/2026-11-22-canvas-loop-mountsketch-host-params.md).
- The judge guessed 0 of 5 libraries; it took the D3 and PixiJS builds for canvas-loop.

## Code (judge read the source, libraries named)

Implementation efficiency, 1–5 (5 lean and idiomatic). Worksheet from the tranche-1 reading; the others from tranche 2, which re-read physics with all six builds. Source: `results/judge-code-tranche{1,2}.md`.

| Piece | canvas-loop | D3 | p5.js | PixiJS | Easiest to build well |
|---|---|---|---|---|---|
| Worksheet | 1 | 4 | 2 | 3 | D3: HTML wraps, focuses and announces; SVG `viewBox` sizes the diagram |
| Fourier | 2 | 4 | 3 | 2 | D3: axis, scale and keyed updates; the only build to ease term changes |
| Physics | 3, 3 | 4, 4 | 2 | 4 | canvas-loop: input messages, clock and synthesized voices; all six wrote their own physics |
| Character | 3 | — | 4 | 4 | canvas-loop: gait, planted feet, two-bone IK, blink and breath |
| Dusk | 5 | — | 3 | 4 | canvas-loop: wash, bleed, paper and pictures; PixiJS wrote a paper shader, p5.js deformed paths and pixel work |

The same judge scored the physics canvas-loop builds 2 and 2 in tranche 1, and 3 and 3 in tranche 2; read single-point differences as noise.

## What each library made easy or hard

**canvas-loop.**
- Easy: sound (`noise`, `pluck`, marimba voices; no Web Audio code), input as messages with a fixed clock, walking (`walkGait`, `twoBone`, `blink`, `breath`), and painterly surfaces (wash, paper, brushes, cached pictures).
- Hard: prose and layout. Styled text runs do not wrap, the sketch has one fixed size, and tab order is undocumented.
- Wasteful by default: each `tick` returns a new model, so `draw` runs every frame and static art is rebuilt. Only the dusk agent used `v.picture`. Nothing warned the others, because each frame stayed cheap.
- Costly to learn: every agent read the docs first.

**D3.** Best where the piece is a chart or a document: the worksheet (HTML plus SVG) and the Fourier plot (axis, scale, keyed joins). In physics, retained SVG nodes kept settled blocks cheap. One harness confound: the bundler dropped `d3-transition` during the worksheet build, which cost that agent a round.

**p5.js.** Fastest build of any (Fourier, 2.4 min), and first in blind quality on Fourier, physics and character. For painterly work it had nothing to offer: the agent built washes from deformed paths, clipping and pixel work. Full redraw is its default, and `createGraphics` caching was used only where the agent thought of it.

**PixiJS.** The retained scene graph made static art cheap when the agent used it. Watercolor needed a custom paper shader, and that build won dusk on blind quality. The WebGL canvas reads back blank without `preserveDrawingBuffer`, which tripped the first harness.

## Harness confounds

- The first harness read canvases back to check for visible change. WebGL and canvas-loop's WebGPU canvas read blank, so canvas-loop alone showed "no visible change" on some steps. Fixed before the final measurements with page screenshots; physics/PixiJS keeps the `preserveDrawingBuffer` flag it added for the old check.
- The audio hook missed canvas-loop's buffer sources, and Space arrived as repeated keydowns, during physics run 1 (fixed).
- The first refresh-rate detection picked 120 Hz and counted most physics frames as dropped (fixed to 60 Hz).
- Videos have no sound; sound starts were counted and given to the judge.
- **The worksheet setup steered canvas-loop to an all-canvas page.** The brief allowed HTML in every system, but the D3, p5.js and PixiJS agents started from an HTML page template, and the canvas-loop agent was pointed at `cli page`, which generates the whole page around one sketch. canvas-loop can be embedded in a page of your own (`mountSketch` from `@ianbicking/canvas-loop/browser`, `canvas-loop/TEA.md` "Dual-export entries"), and controlled params let HTML inputs drive it (`canvas-loop/README.md` "Uncontrolled vs controlled"). The figure fills its host's width and redraws at the new size, so HTML prose around a canvas-loop diagram would have rewrapped at 600 px. The harness had no such template, so the worksheet's last place partly measured the setup. The rerun above tested this: with HTML, canvas-loop met the reflow item and moved from 5th to 4th of 5.
- Subagents could not use the Write tool outside the repo, so every agent wrote its report through the shell.

## Recommendations and issues

| Finding | Disposition | Filed |
|---|---|---|
| Static art rebuilt every frame; no warning | Adopt: a development warning, and the idle pattern in TEA.md | [canvas-loop-idle-and-static-redraw](../../issues/features/2026-11-22-canvas-loop-idle-and-static-redraw.md) |
| Styled text runs cannot wrap | Adopt | [canvas-loop-styled-text-wrap](../../issues/features/2026-11-22-canvas-loop-styled-text-wrap.md) |
| No reflow at narrow width | Adapt: HTML around the figure works today (rerun); document it with an example | [canvas-loop-reflow-at-narrow-width](../../issues/exploration/2026-11-22-canvas-loop-reflow-at-narrow-width.md) |
| Tab order of `v.control` undocumented | Adopt (docs) | [canvas-loop-control-tab-order](../../issues/docs-and-chores/2026-11-22-canvas-loop-control-tab-order.md) |
| No fading-trail stroke | Adopt | [canvas-loop-fading-trail](../../issues/closed/features/2026-11-22-canvas-loop-fading-trail.md) |
| `mountSketch` has no host param setter or sound unlock | Adopt | [canvas-loop-mountsketch-host-params](../../issues/closed/features/2026-11-22-canvas-loop-mountsketch-host-params.md) |
| 1.3–1.5× final context, 1.4–2.7× tokens processed, 1.1–2.1× requests per build | Investigate: measure what agents read, then consider a task-indexed entry point | [canvas-loop-agent-token-overhead](../../issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md) |
| Dusk paper grain read as coarse and uniform | Reject: the boxholder, viewing dusk live, rated canvas-loop's look above p5.js and level with or above PixiJS | — |
| Judging from small stills | Adapt for a next round: judge from full-size video or live pages | — |
| Repeat runs, pieces 2 and 4 | Later: one run per cell cannot rank libraries on quality | — |
