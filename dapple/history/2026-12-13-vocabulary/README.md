# Dapple's vocabulary: what was decided on 13 December 2026, and why

*A dated record. It describes decisions made that day and the evidence for
them. Names here may have changed since; the current vocabulary is whatever
the docs use.*

The owner asked for the library's names to be designed on purpose: "we want
to get this right, and not just use the names that came about mostly on
accident", "not just to best-fit these, but also avoid ambiguity or
confusion", and "if something is a well understood term from SVG or other
well understood APIs, that is a good reason for a name". They suggested
tests: "asking a bare agent with only a basic idea of the library, what it
thinks a name/category/type would refer to."

The work went in three stages, with Astra 6.3 (gpt-6.3-astra) and Claude
working separately at each stage and then comparing: what things need
names; candidate names; tests with bare agents.

## Who decided what

- **The owner** decided the boundaries, quoted below.
- **Claude** decided the names marked "Claude" below, at the owner's
  request ("try to find a way to come to a good decision when it's up to
  you. (Using Astra too.)"), from the tests and Astra's independent review.
  Astra agreed with each unless noted. These are open to the owner's
  review; nothing here was merged without it.
- **Two were left for the owner** and decided on 14 December (below):
  "figure" against "piece", and "picture" against "symbol".

## The owner's boundary decisions

- One ordinary word for the work everywhere, plus a technical word for a
  mounted occurrence: "All that lifetime runtime stuff is very distinct
  from the abstract idea of a drawing, and speaks to the outside of the
  drawing (how you use it from the outside, the seam)." "Probably more
  like mounting vs not".
- Every one "should at least be a directory, not a stand-alone file. Then
  an envelope (conventionally-named .json file, probably)." "Piece is no
  good. Figure perhaps, that's what beebox uses. Illustration is often
  what I say, though sometimes that feels like a subset".
- No general idea of a depicted subject: "A game might have wildly
  different things in one drawing".
- The envelope: "room for some metadata. But mostly informational. But
  there should be room for metadata like codapple might use. For instance,
  showing off specific moments (as inputs)… we shouldn't try to force the
  enclosing document or system render the figure one way, though still
  offer a proper default way."
- Kinds (illustration, explainer, toy, map): "There's no schema for these."
- "Time steps are a kind of input, but not every figure uses it".
- "if it is included/rendered in dapple, then it's on screen".
- Splitting reusable artwork into several ideas "doesn't seem… useful".
- Group: "not that big a deal that it overlaps with <g>"; region: "you'll
  have to figure it out"; triggers: "I don't know what triggers are".

## The tests

Bare agents were Claude Haiku and Claude Sonnet run with `claude -p` in an
empty directory, given only the five lines in `probes/blurb.txt`. Twelve of
each per probe unless noted. `probes/` holds the questions and the
runners; `answers/` holds every raw answer.

| Probe | What it asked |
|---|---|
| A | A thing described without its name: what would you call it? |
| B | A current word with one line of context: what does it mean? (All words in one prompt, so meanings leaked between lines; read with care.) |
| C | Forced choice among candidates. **Flawed**: its question ids named an answer ("setting", "summary", "isolate"). Astra caught this. |
| G | Probe C again with opaque ids. Use G, not C. |
| D | One word per agent, in one sentence: what does it mean? Five of each model. |
| E | Write code with only the call names listed (`v.rect`, `v.at`, `v.group`…): rotate a pair of shapes and fade the pair as one. Ten of each model per variant. |
| F | A regions declaration with different field names, then three yes/no questions. Six of each model per variant. |
| H | Probe E again with one docs example in view and a different task, under the old API (`v.at` and `v.group`) and the new one (`d.group` only). Ten of each model per variant. Run after the decisions, to check them. |

Limits: one model family; small numbers; the forced choices show what an
agent would produce, not what it can understand, which probe D tests
separately.

## Decisions

### The work, and its running occurrence

| | Decision | Evidence |
|---|---|---|
| The work | **figure** (the owner, 14 December) | Understood in context by 10 of 10 ("A Dapple figure lives in a directory; its manifest describes it"). Never produced unprompted: G piece 18, project 4, work 1, figure 1 of 24. "Give each figure in the crowd…" is read as a person, as expected, so depicted people become *characters* in the docs. |
| Mounted occurrence | **mount**, noun and verb (Claude) | Understood by 10 of 10, each explaining it as "one running instance". Agents produce *instance* (G 22 of 24), but agents also call a placed picture "an instance", and the owner framed it as "mounting vs not". Define it once: a mount is one running instance of a figure. |
| The facts file | **manifest**, named `dapple.json` (Claude) | A: manifest 22 of 24. G: metadata 13, manifest 11; file name manifest.json 10, dapple.json 6. `manifest.json` is already the web app manifest; `dapple.json` marks a directory as a dapple figure, which the probe did not measure. |
| In the manifest | `title`, `description`, credits; **moments** (named, each given as inputs); `preview` (a moment); `presentation` (defaults a host may override); `renderers: { checked, preferred }`; `hosts` (sections dapple keeps and ignores) | moments: G 16 of 24 (bookmarks 8). checked renderers: G checkedRenderers 15, verified 9. Shape proposed by Astra from the owner's description. |
| "sketch" | Retired as a term (Claude) | Read as "a rough or unfinished draft"; p5's meaning (mutable state, immediate drawing) is the wrong model. The module is the figure's *entry module*. |

### The program

| | Decision | Evidence |
|---|---|---|
| Declared size | `export const size` (was `canvas`); prose says "logical size" (Claude) | `canvas` was understood as a size (B) but means three things in the docs. G: size 9, logicalSize 7, viewBox 7. Astra first proposed `logicalSize` and changed to `size`. |
| The drawing-calls object | type **`DrawTools`**, written `d`; `Util` becomes **`UpdateTools`**, written `u` (Claude) | `View` was produced by nobody (A: draw 16 of 24). G: DrawTools 8, Draw 7, Builder 5, DrawingContext 4. Weak margin; `Draw` collides with the `draw` function. |
| `init`, `update`, `draw`, `Model`, `Msg` | Unchanged | Elm's names, understood. |
| Settings | **`params`** stays (Claude) | A: param/parameter 14, setting 8. G: parameter 12, param 5, setting 4. Understood correctly in B. |
| A value-less button | kind **`"button"`** (was `"trigger"`) (Claude) | G: button 21 of 24. The owner did not recognise "trigger". |
| State summary for a host | export **`summary`** (was `activity`) (Claude) | `activity` was read as "is it busy or animating" by nearly every agent (B, D). G: summary 6, summarize 6, describe 5, status 4, activity 0. |

### Time

| | Decision | Evidence |
|---|---|---|
| One advance of simulated time, its number, and the message | **tick** for all three (Claude; Astra proposed *step* for the number and *tick* for the message) | A: tick 24 of 24. G: noun tick 21; key in the inputs file tick 16, step 3, frame 0. One word, already the message's name. |
| The rendered result | "image" in prose; a saved one is a **snapshot** (Claude) | G: snapshot 12, image 6, still 5, frame 1. |
| "frame" | Only for what a screen or an exported animation counts (frames per second) | "frame" for the time step was chosen by nobody (G) and meant three things in the docs. |
| Spellings that follow | `{ "tick": 40, … }` in inputs files; `--ticks`; `tick-0040.png` | |

The browser shows an image of the starting state before tick 0; a headless
run's first image follows tick 0. `--ticks 41` runs ticks 0 through 40;
inputs at tick 40 arrive before that tick.

### Drawing

| | Decision | Evidence |
|---|---|---|
| `group` and `at` | **`group` becomes SVG's `<g>`**: it takes the transform fields, and composites its children as one only when opacity, blend, effects or lighting ask for it, or when `isolate: true` says so. **`at` is removed.** (Claude and Astra; a change of behaviour, not only of name) | E: with `v.at` and `v.group` both listed, 20 of 20 agents put the rotation on `v.group` and none used `v.at`. A: asked to name the transforming container, group 20 of 24. D: asked whether `v.group({}, [a, b])` changes what is drawn, agents said no, as in SVG; today it does. G: isolate 10, layer 8, flatten 6. |
| SVG's transform string | Not accepted; the structured fields (`translate`, `rotate`, `scale`, `pivot`, `matrix`) are the one spelling, with a diagnostic for `transform:` (Astra; Claude had proposed accepting both) | E: 14 to 20 of 20 guessed `transform: "rotate(30 80 60)"`, but with nothing to read. One spelling keeps type checking and a fixed order. To be tested again with an example in view. |
| Shapes' arguments | Unchanged (positional), with diagnostics for attribute objects | E: nearly all guessed `v.rect({ x, y, width, height })`, split on where `fill` goes. Same reasoning as above. |
| Checked afterwards | With one example in view (probe H), 0 of 40 agents wrote a transform string or an attribute object; rotation about a point was right 40 of 40. Under the old API 5 of 20 invented option names (`x`, `y`, `at`) for the move; under the new one none did, and 18 of 20 wrote `translate: [200, 100]`. | The first read of the docs needs such an example. |
| Reusable artwork | **`symbol` and `use`** (the owner, 14 December; Claude and Astra had provisionally kept `picture` and `place`) | G: symbol 20 of 24. D: `v.use` guessed 9 of 10 from `v.symbol`; `v.place` 3 of 10 from `v.picture`. |
| "picture" | Retired as a dapple term | |
| Collective word for group, clip, mask | "container" in prose; "scope" retired | "scope" was read as a namespace (B). |

### Regions

| | Decision | Evidence |
|---|---|---|
| The member and the set | **region** stays; `regions()`; "region set" in prose (Claude) | The word matters less than the field: see next row. G preferred item 13, tile 7, region 3, but "item" names nothing and a tile is a fixed grid square. |
| Its rectangle | **`cullBox`** (was `box`) (Claude) | F, right answers of 12 for "can it draw outside", "is it used for clicks", "is it skipped off screen": `bounds` 3 / 0 / 3; `extent` 1 / 0 / 7; `visibleBox` 1 / 5 / 12; **`cullBox` 10 / 12 / 12**; with `parts` instead of `regions`, 9 / 11 / 11. |
| How to teach it | "The cull box must contain everything the region paints. It controls when dapple can skip drawing. It does not clip, and it is not a click target. Batched neighbours can be drawn together." (Astra) | |
| Other fields | `width` → `referenceWidth`, `minPx` → `minWidthPx`, `fadePx` → `fadeOverPx` (Astra; not tested) | |

### Input, space, checking, renderers

| | Decision | Evidence |
|---|---|---|
| The scripted file | **inputs file**, `--inputs`, `*-inputs.json` (Claude). One entry is an input; `update` receives a message. | "events file" was read as a log of what happened. G: inputs file 12, script 10, events file 0. The owner's own word: "as inputs". |
| `name`, `target` | Unchanged | Agents offered `tag` and `id` (G), but names need not be unique, which `id` would deny. |
| The visible rectangle | **viewport**; the mapping is the **camera** | A and G: viewport 23 or 24 of 24. |
| What a renderer leaves out | **unsupported** features, reported for what this drawing used | G: unsupported 24 of 24. |
| Words kept out of author docs | scene, tile, layer (except the HTML layer), mesh, lowering | Renderer words. |

## Decided by the owner on 14 December 2026

Claude put the open questions to the owner in conversation, after the
owner said some of the comments "should have [been] discussed".

**"figure", not "piece".** "to me it has no association whatsoever. Like a
piece is like kind of as generic as an instance, but even weirder, and so
it doesn't make me think of this thing at all." Claude then pointed out a
flaw in its own probes: the description of the unit said "a gallery lists
them", and "gallery piece" is a stock phrase, so the wording led agents to
"piece". The owner: "that is wildly wrong. That is some terrible science.
So yeah, we keep figure." The counts for "piece" in probes A, C and G
should not be relied on. (Agents asked what "figure" means in a sentence
all understood it.)

**"symbol" and "use", not "picture" and "place".** Shown the reusable
recording explained plainly and the test results (symbol 20 of 24; `use`
guessed 9 times in 10 against 3 in 10 for `place`), the owner: "symbol and
use sound great. I think that's exactly the kind of change we wanted to
make then… if that's an SVG symbol, then there we go." This overturns the
provisional decision by Claude and Astra to keep `picture`. The type gets
a name that does not shadow JavaScript's `Symbol`; a loaded image and a
block of pixels are used the same way.

**"button"**: "button seems more conventional. Trigger sounds too fancy."

**`group` as SVG's `<g>`**: "your testing there was extremely productive…
You're matching intuition there, agent intuition, not just naming".

**"tick" is fine, but it was not the point.** "some figures just, they
don't animate automatically. Like you can just have a figure that the only
thing that can possibly change is a button click… So time isn't like a
fixed part of it".

### A design decision that came out of it: a figure declares its inputs

Claude explained that dapple today sends time to every figure and makes
every scripted input name a time. The owner had assumed otherwise: "I
thought drawing could basically say, like, I don't want time, and then not
receive it, and that becomes part of what it is… I would like it not to
receive input that it doesn't want to use, because we want to know that
it's not contingent on those inputs… that's true for like all the kinds of
inputs, I think. That we want to like clearly identify which inputs it
actually cares to use, because we're going to be able to reason based on
that." And: "Maybe this is just like an accidental design issue that's
important that we stumbled upon".

So: a figure declares which inputs it uses, receives only those, and the
declaration can be read from outside. Keyboard and wheel or pinch input
already work this way (`keys`, `gestures`); time and the pointer do not.
The design (one declaration, the narrowed `Msg` type, a figure with no
time, inputs files without tick numbers) is Claude's proposal to be worked
out with Astra; the principle is the owner's.

## Order of implementation (Astra's)

1. Record reference renders. 2. The `group` change (behaviour; a codemod
turns every old `group` into `group({ …, isolate: true })` so no pixel
moves, then removes isolation where pixels prove it unnecessary).
3. `DrawTools`, `UpdateTools`, region fields. 4. `size`, `summary`,
`button`, mount names. 5. `tick` and inputs across formats and the CLI.
6. Figure directories and manifests. 7. Prose and generated docs. Files
keep their names until step 6 so each moves once.
