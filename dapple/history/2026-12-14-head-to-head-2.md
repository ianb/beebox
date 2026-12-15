# Dapple against D3, p5.js and PixiJS, second round (14 December 2026)

A record of an evaluation. It describes dapple at commit `2d0895f`,
installed as a package. Claude designed and ran it; where a subagent or
Astra 6.3 (gpt-6.3-astra) did a part, that is said.

## What the owner asked for

14 December 2026: "we're going to do another eval of Dapple against
Pixie.js, P5.js, D3 or something like that. Maybe those three again. We did
that before. And I'd like to do it again to see how the agent does with
these things. I don't know what the right answer is there, but just want to
how sophisticated it should be, whether we should look for places where
Dapple its features are helpful, which I think is something a little bit
more complicated or involving more kind of user interactions". And then:
"I want one of the items (or an additional item?) to be a more artistic
kind of creation, maybe something from the gallery".

The first round, of 22 November 2026, is written up
[in the Bee Box repository](https://github.com/ianb/beebox/blob/f80467fce387fdfcf4577b0397dea491c36d149e/research/canvas-loop-head-to-head/README.md).
Its lesson for method was that one run per cell cannot rank libraries, so
this round ran fewer pieces, three times each. The choice of pieces, the
briefs and the method below are Claude's.

## Method

- **Pieces.** Four, each at 900×600 CSS px, with a fixed checklist and a
  quality rubric:
  1. *Diagram*: a still, labelled cross-section of a volcano, with a text
     alternative for screen readers and no per-frame work.
  2. *Physics*: the stacking-blocks game of the first round, brief
     unchanged (pointer, keys, score, sound).
  3. *Explainer*: a thin-lens ray diagram with a draggable object, a
     focal-length slider, a step mode, status and readout as real page
     text, and three named states the builder must reproduce as stills.
  4. *Canal*: a canal town at night in thick broken-colour oil
     brushstrokes, written from the description of the gallery's Night
     Canal. Builders could not see the gallery.
- **Builders.** Fresh headless agents (`claude -p`, Claude Opus 5.5), one
  per build, 80-turn cap, three runs per piece and system: 48 builds.
- **Systems.** D3 7.9.2, p5.js 2.4.0 and PixiJS 8.23.0 from running
  starter templates, as in the first round. Dapple as a packed, installed
  package in a project whose `AGENTS.md` is what `dapple agent-setup`
  writes, with an empty `figure/` directory; the package does not ship
  `gallery/`. Dapple builders were told to learn from the installed docs
  only. No build fetched the web or read another build (checked in the
  transcripts).
- **Acceptance.** One script per piece, played with real input in Chrome
  for Testing 149 at device ratio 2, checking text, targets and sound
  starts. It cannot read text drawn on a canvas or judge a picture.
- **Process numbers.** Model requests and tokens processed (input, cache
  writes, cache reads, output), from each build's transcript.
- **Judging.** Astra ranked each piece's twelve builds blind from stills,
  with the page chrome that `dapple page` adds cropped away. One judge,
  stills only: motion, feel and sound were not judged.
- **Transcript analysis.** A Claude subagent classified all 967 tool
  calls with scripts.

The harness, briefs, builds, transcripts and judge output are on the
owner's machine, outside this repository.

## Results

**Every build finished and passed acceptance** (48 of 48). Frame timing did
not separate the systems: every measured build held 16.7 ms at the median.

### Cost

Per build, mean of three runs:

| Piece | dapple requests · tokens | D3 | p5.js | PixiJS | dapple ÷ mean of others (tokens) |
| --- | --- | --- | --- | --- | --- |
| Diagram | 27.7 · 1.81M | 16.7 · 0.87M | 16.7 · 0.89M | 14.3 · 0.70M | 2.2 |
| Physics | 29.0 · 2.22M | 9.7 · 0.48M | 11.0 · 0.56M | 11.3 · 0.54M | 4.2 |
| Explainer | 29.0 · 2.18M | 15.3 · 0.80M | 15.7 · 0.80M | 14.3 · 0.73M | 2.8 |
| Canal | 28.3 · 2.75M | 24.7 · 1.94M | 23.7 · 1.84M | 20.3 · 1.64M | 1.5 |

Dapple builds made 28.5 requests and processed 2.24M tokens on average; the
others 16.1 and 0.98M. Wall time was closer: about 4.1 minutes against 3.5 on
the first three pieces, and about 9 minutes for every system on the canal.

**These numbers do not show the December changes made agents cheaper.** On
the unchanged physics brief, dapple took 28 requests and 2.53M tokens in
November's second run and 29.0 and 2.22M now. The other libraries' numbers
fell by more than half between rounds, but the two rounds ran builders
differently (subagents then, `claude -p` now), so only comparisons inside
this round are sound.

### Where the extra cost goes

From the transcript analysis, per dapple build against the mean of the
others:

| Activity | dapple requests · tokens | others |
| --- | --- | --- |
| Learning the library (docs, source, examples) | 7.0 · 410k | 0.3 · 10k |
| Headless renders and looking at them | 5.3 · 462k | 0 |
| Writing code | 4.0 · 339k | 2.8 · 174k |
| Browser checks | 3.5 · 342k | 5.1 · 362k |

- The largest single cause is docs carried in context: about 30k tokens of
  library material are read before the first line of code and then paid
  for again on some 21 later requests (about 650k of the 1,260k excess).
  `docs/start.md` (18 KB) was read whole, first, by all twelve.
- The headless loop is extra work where a browser check is cheap. On
  physics the other systems never opened a browser at all. On the canal
  it replaced half the others' browser looks, which is why that piece is
  nearly level.
- **First attempt.** 3 of 12 dapple builds passed their first check,
  against 29 of 36 for the others. Eight failed on TypeScript strictness
  (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), not on
  dapple's API.
- **Lookups the docs did not answer in one place.** Embedding a figure in
  a page (`mountFigure`, its CSS import and types, the event payloads):
  35 requests across 10 builds, 4 of which read `mount.ts`.
- **Other recurring errors.** An inputs file with `mouseup` rejected by
  `accepts` (3 of 3 physics builds); guessed snapshot filenames (2
  builds); `dapple page` giving the canvas no accessible name (3 of 3
  diagram builds, which then wrote their own pages); the generated page
  not fitting 900×600.
- **Not a problem.** No build confused `pnpm cli` with the installed
  `dapple` command, though the installed docs still say `pnpm cli`; none
  had trouble with manifests or key focus.

### Quality (one blind judge, stills)

Mean rank of each system's three builds among the twelve; lower is better.

| Piece | dapple | D3 | p5.js | PixiJS |
| --- | --- | --- | --- | --- |
| Diagram | 9.7 | 3.0 | 5.7 | 6.7 |
| Physics | 5.7 | 6.0 | 9.3 | 5.0 |
| Explainer | 7.7 | 3.3 | 5.7 | 9.3 |
| Canal | 9.0 | 7.0 | 4.0 | 6.0 |

- **One dapple explainer is wrong**: its centre ray bounces off the lens
  instead of passing through. Claude confirmed it in the still. It passed
  acceptance, and its builder looked at its output without noticing.
- **Canal.** The three dapple builds ranked 4th, 11th and 12th. The two
  at the bottom used the page `dapple page` generates, which draws the
  picture smaller; the judge faulted heavy outlines and repeated windows.
  All three used only the `oil` brush and the `glow` effect; none used
  lighting, though all three read its doc.
- **Diagram.** The three dapple builds ranked 8th, 9th and 12th, on label
  placement and finish. All three wrote label and leader-line layout by
  hand.
- Within a system the spread is wide (D3's diagrams ranked 1st, 1st and
  7th), so a difference of a place or two means nothing.

### The owner's view of the pictures

The owner looked at all twelve builds of each piece on 14 December 2026 and
disagreed with the judge on the canal:

- "Night canal: dapple definitely wins. Maybe I'd score it dapple, p5, D3,
  pixijs"
- "Volcano: hard to say, they are all very similar. Though dapple has some
  issues."
- "Same with thin lens, all very simlar. They all seem to suffer from poor
  equation text (no latex or anything)"
- "stacking blocks: can't really say, they all look basically the same,
  but might behave differently"

As in the first round, the owner's view of the painted piece is the one to
act on; the judge saw two of the dapple canals cropped from a smaller
picture and enlarged.

### What dapple's features did

- Used: declared inputs with `wake`, `summary`, `hitPad`, `d.symbol`
  (after the redraw warning told three builds to), the sound voices,
  `mountFigure` with `onEvent`.
- Headless warnings caught problems a screenshot would likely miss in 6
  builds (overlapping text, a missing glyph, static art redrawn every
  tick).
- Not used by any build: moments, `cli sheet`, the HTML layer, the motion
  helpers, lighting. For the explainer's three named states, builders in
  every system scripted them; dapple's moments were not the route any
  dapple builder took.

## What this supports changing

These are Claude's recommendations from the evidence, in order of
requests saved; none is decided.

1. A task-shaped first read in place of "read `start.md` whole", and one
   complete embedding recipe (`mountFigure`, CSS and types, event
   payloads, fitting a size).
2. `dapple page`: give the canvas an accessible name from the manifest,
   and offer a bare mode that fits the viewport.
3. Stop first renders failing on index and optional-property strictness,
   or show the idiom in the first example.
4. Inputs files: name the fix when `mouseup` is refused, allow `rest` in
   a figure without time, and print snapshot filenames at the end of a
   run.
5. Make the headless look cheaper (one contact sheet by default), and
   say when the page check alone is enough.

## The owner's decisions on the recommendations

14 December 2026, on Claude's list of proposed fixes:

- On first renders failing TypeScript strictness: "strictness is something
  that's not really dapple specific, and someting we do in the development
  of dapple, not evals. So... really neither here nor there, but a note for
  future evals." So this is not a dapple change. **For the next round:**
  give the dapple template the same tsconfig strictness as the other
  templates.
- "accept opacity: sure"
- "better errors, absolutely. Do a scan for other errors that were
  confusing to the agent."
- "printing snapshot filenames seems reasonable"
- "and yes, fix installed docs stuff"
- "Reducing the starting docs is good. One solid example is probably of
  the utmost importance, and it can infer a lot from that"
- "A label helper would be useful, yes, and has come up"

The owner did not answer on a default contact sheet, on saying when the
page check alone is enough, on `dapple page` fitting the viewport, or on a
math helper; those stay open.

## The dapple builds rerun after the fixes

The same day, Claude reran the twelve dapple builds against `407b8fe`:
the 8,000-character first read around one example, the embedding recipe,
style `opacity`, the clearer errors, snapshot names and `d.callouts`. Same
briefs, harness, template and model. All twelve passed acceptance.

| Piece | before: requests · tokens | after |
| --- | --- | --- |
| Diagram | 27.7 · 1.81M | 22.3 · 1.48M |
| Physics | 29.0 · 2.22M | 31.3 · 2.61M |
| Explainer | 29.0 · 2.18M | 24.0 · 1.78M |
| Canal | 28.3 · 2.75M | 29.3 · 2.62M |
| All | 28.5 · 2.24M | 26.8 · 2.12M |

**The fixes did not clearly lower cost.** The overall change is 5% in
tokens, inside the run-to-run spread (single builds ranged from 19 to 35
requests after, 22 to 34 before). The diagram and the explainer each fell
by about 18%, which fits what changed (callouts, the embedding recipe),
but three runs a cell cannot confirm it, and physics rose by as much.

A rough count over the transcripts shows why the shorter first read saved
little: builders still made their first code write at about the ninth
request, as before, and the final context was the same size (about 101k
tokens). They read the short `start.md` and then the topics it routed them
to. The number of headless runs and of images opened did not change (46
runs and 80 images, against 49 and 86), and first renders still failed
the strict type check as often.

So the two largest causes found above are untouched: the headless loop's
several image reads per build, and first renders failing on strictness
(which the owner has said is not dapple's to change). The quality of the
rerun builds was not judged.

## Limits

- Three runs per cell; one judge from one model family; stills only.
- The dapple template starts empty while the others start from a running
  page, and its tsconfig is stricter than theirs.
- Builders loaded the owner's user-level Claude configuration (the same
  for every system), which adds to every request's base context.
- Timing and video were captured for 39 builds; the nine non-dapple canal
  builds have stills only.
- Harness wording cost dapple builds some requests: `__targets` is a
  harness term six builds searched dapple's docs for.
