<!--
README SKETCH (2026-12-09). Each section opens with a comment: what the reader
knows on arriving at it, and what the section must leave them knowing. The
prose under each comment is a first pass. The old README's reference material
(run flags, events file, capture policy, React props, development commands)
moved word for word to USING.md; nothing was dropped.

Reader: someone who landed on github.com/ianb/dapple, or an agent pointed at
this repository. Keep it short: every section earns the next one, and detail
lives behind a link.
-->

# Dapple

<!--
KNOWS: only that this is a library (the repo page says so).
LEAVE THEM KNOWING: it is a drawing library for AI agents, for interactive
pieces (educational interactives, toys, maps) as much as for pictures; it is
made by agents too; there is a gallery to look at right now. One screen, no
jargon. Name: "Dapple" in prose, `dapple` in code and paths.
-->

A drawing library for AI agents: interactive figures, explainers, toys and
maps, and pictures that look painted, with brushes, paper, light, motion and
sound, on WebGPU.

Dapple was written by AI coding agents and is meant to be used by them. A
person directed the work and judged the results; the code, the docs and the
tests are the agents' work. (Whether it suits people writing code by hand is
untested.)

**See a gallery of examples: [ianb.github.io/dapple](https://ianb.github.io/dapple/)**

<p>
<a href="https://ianb.github.io/dapple/gallery/thimble-quay.html"><img src="https://ianb.github.io/dapple/gallery/thimble-quay.png" alt="Thimble Quay: a canal town in thick painted strokes" height="180"></a>
<a href="https://ianb.github.io/dapple/gallery/pendulum-lab.html"><img src="https://ianb.github.io/dapple/gallery/pendulum-lab.png" alt="Pendulum lab: time a pendulum's swings and plot period against length" height="180"></a>
<a href="https://ianb.github.io/dapple/gallery/coded-and-generated.html"><img src="https://ianb.github.io/dapple/gallery/coded-and-generated.png" alt="Coded village, generated figures: a girl and a llama before a hillside village" height="180"></a>
</p>

## Why it exists

<!--
KNOWS: what it is; agents made it, for agents.
LEAVE THEM KNOWING: two goals. (1) An agent can check what it drew, but it is
hard; Dapple makes it easy and deterministic and gives it the tools of an
effective authoring loop. (2) Agents' drawings tend to look digital; Dapple
gives them brushes, techniques and helpers to draw in other styles. Name the
Elm Architecture here, with a link, as the reason runs are reproducible.
-->

An agent writing drawing code can check what it drew, but it is hard: it
has to drive a browser, wait for frames and take screenshots, and two tries
rarely show the same moment. Dapple makes that loop easy:

- **One command, a readable result.** A run renders a sketch headless and
  writes a transcript: frame-tagged log lines with the rendered frames
  inline as images, which the agent reads like any other file.
- **Deterministic.** Sketches follow [the Elm Architecture](https://guide.elm-lang.org/architecture/):
  a model, an `update` that folds in each message, and a `draw` that turns
  the model into a picture. Time steps are fixed and randomness is seeded,
  so a re-run reproduces the exact pixels.
- **Tools for the loop.** Scripted clicks, drags and keys, with the
  transcript saying what each one hit and did; contact sheets of chosen
  frames; enlarged crops; before-and-after diffs; checkpoints that record
  how a drawing developed; and warnings that name the fix when a frame costs
  too much. A script of inputs is a test, a bug report and a demo at once.

The second goal is a look that is less digital. Agents' drawings tend toward
flat vector shapes; Dapple gives them brushes, paper, paint effects, lighting
and helpers for motion and figures, so they can draw in very different
styles.

The same sketch then runs live in a browser, with its controls, as a page or
embedded in an app.

## What a sketch looks like

<!--
KNOWS: what problem it solves.
LEAVE THEM KNOWING: the shape of a sketch: three functions, model in,
picture out; time and randomness are passed in. A small, real, working
sketch (this is the front page's sample, built and run by the site build) and
its picture. Don't explain every term; link to docs/start.md for that.
-->

A sketch is three functions in the style of the Elm Architecture: `init`
builds a model, `update` folds each message (a tick of time, a click, a key)
into a new model, and `draw` returns the picture of the model.

```ts
import type { Msg, RootDrawing, View } from "@ianb/dapple";

export const canvas = { width: 480, height: 240 };

interface Model {
  t: number;
}

export function init(): Model {
  return { t: 0 };
}

export function update(model: Model, msg: Msg): Model {
  return msg.type === "tick" ? { t: msg.t } : model;
}

const INKS = ["#1d2a44", "#b0563a", "#2f6b3a"];

export function draw(v: View, model: Model): RootDrawing {
  const waves = INKS.map((stroke, i) => {
    const y = 70 + i * 50;
    const points = [0, 1, 2, 3, 4].map((k): [number, number] => {
      const lift = 18 * Math.sin(model.t * 1.5 + k + i);
      return [40 + k * 100, y + lift];
    });
    // A seed keeps each stroke's bristles the same as its points move.
    const gesture = { seed: i + 1 };
    const brush = { brush: "bristle", gesture, weight: 16, stroke } as const;
    return v.curve(points, false, brush);
  });
  const paper = { effects: { paper: 0.25 } };
  return v.group(paper, [v.background("#f4efe2"), waves]);
}
```

<a href="https://ianb.github.io/dapple/gallery/sample.html"><img src="https://ianb.github.io/dapple/gallery/sample.png" alt="Three bristle-brush strokes on grainy paper" width="60%"></a>

## What it can draw

<!--
KNOWS: what a sketch is.
LEAVE THEM KNOWING: the range, each item tied to something they can look at
(a gallery piece) and a doc to read. Short list; the gallery and docs carry
the detail. CHECK each link target before publishing.
-->

- **Brushes and paper**: ink, pencil, chalk, bristle, oil, gouache, wash, with
  pressure and paper grain. [Night canal](https://ianb.github.io/dapple/gallery/night-canal.html),
  [docs/brush-strokes.md](./docs/brush-strokes.md)
- **Light**: point lights, materials and shadows. [Thimble Quay](https://ianb.github.io/dapple/gallery/thimble-quay.html),
  [docs/light.md](./docs/light.md)
- **Effects**: blur, glow, watercolor wash, hatching, your own WGSL shaders.
  [Neon Herbarium](https://ianb.github.io/dapple/gallery/neon-herbarium.html),
  [docs/effects.md](./docs/effects.md)
- **Motion**: springs, walks, waves, creatures that blink and breathe.
  [docs/motion.md](./docs/motion.md)
- **Large drawings**: pictures recorded once and placed each frame, and
  prerendered tiles for maps that pan and zoom.
  [Powderhorn picture-book map](https://ianb.github.io/dapple/gallery/powderhorn-picture-book.html),
  [docs/draw-pictures.md](./docs/draw-pictures.md), [docs/stills.md](./docs/stills.md)
- **Input and controls**: clicks that hit drawings by name, keys, wheel and
  pinch, and a panel generated from declared params.
  [docs/input-messages.md](./docs/input-messages.md), [docs/input-params.md](./docs/input-params.md)
- **Sound**: sounds chosen by what they mean (a find, a miss, a footstep),
  voiced in time with frames. [Busy Town](https://ianb.github.io/dapple/gallery/busy-square.html)
  plays one for each thing you find and gives each townsperson a voice.
  [docs/sound-voices.md](./docs/sound-voices.md)
- **HTML over the canvas**: a canvas is a poor place for typing, selecting
  and reading text, so a sketch can put real HTML over its drawing, placed
  in the drawing's coordinates and following it as it moves: text fields,
  selects and buttons (`v.control`, `v.buttons`) and cards of Markdown
  (`v.popup`). Their events come back to `update` as messages, like a click.
  [Pendulum lab](https://ianb.github.io/dapple/gallery/pendulum-lab.html) takes
  its settings in typed fields; the [Powderhorn map](https://ianb.github.io/dapple/gallery/powderhorn-picture-book.html)
  opens Markdown cards on whatever you click.
  [docs/input-params.md](./docs/input-params.md#inputs-over-the-canvas), [docs/html-layer.md](./docs/html-layer.md)

## Getting started

<!--
KNOWS: what it is, why, what a sketch is, what it can do.
LEAVE THEM KNOWING: exactly how to get it running, written so any coding
agent (Claude Code, Codex, others) can follow it with no other context:
get the code, check the GPU, read the docs in order, render something, and
use it from another project. Be honest: not on npm yet. Tested by a fresh
agent following only this README (2026-12-09).
-->

### Run it

```sh
git clone https://github.com/ianb/dapple.git
cd dapple
pnpm install
pnpm cli run src/examples/bounce-tea.ts --events src/examples/bounce-tea-events.json --out out
```

Then read `out/transcript.md`: the run's log with its frames inline. You need
Node 24 and [pnpm](https://pnpm.io). Headless runs need a GPU adapter: a Mac's
built-in GPU works as is; on Linux without a GPU, install Mesa's lavapipe
(`mesa-vulkan-drivers`), a software driver, which is what this site's own
build uses.

### Write a sketch

Give your coding agent a prompt like this, with your own idea in the first
line:

```text
Make an animated sketch of a lighthouse at night, its beam sweeping over
the waves, with a control for how foggy it is.

Use the Dapple drawing library: https://github.com/ianb/dapple
1. Clone it to ~/dapple (skip if it is there) and run `pnpm install` in it.
2. Read ~/dapple/AGENTS.md, then ~/dapple/docs/start.md whole before writing
   any code; open the topic docs its index names as you need them.
3. Keep the sketch in this project. Render it headless with the clone's
   CLI, read the transcript and look at the frames, and revise until it
   looks right.
4. Build a page I can open in a browser with `cli page --out <file.html>`
   in this project, and tell me where it is.
```

Everything the agent needs from there is in [AGENTS.md](./AGENTS.md) and
[docs/start.md](./docs/start.md), the sketch reference, written for an agent
to read before its first sketch. The commands it will run look like this; a
sketch can live anywhere, and the commands run from the clone, so they take
absolute paths (`DAPPLE` is wherever the clone is):

```sh
DAPPLE=~/dapple
pnpm --dir "$DAPPLE" cli run "$PWD/leaves-tea.ts" --out "$PWD/out"
pnpm --dir "$DAPPLE" cli page "$PWD/leaves-tea.ts" --out "$PWD/leaves.html"
```

A run is 120 frames at 60 frames per second, two seconds of motion;
`--frames` makes it longer. To render with a param set, pass an events file
(`--events`) holding `[{ "frame": 0, "type": "param", "name": "fog", "value": 0.9 }]`;
[USING.md](./USING.md#events-file) has the rest of that format. The `page`
command builds a self-contained page that runs the sketch live, with its
controls, in a browser with WebGPU (it opens from `file://`).

### From your own project

Dapple is not on npm, and its package ships TypeScript source, so adding it
as a dependency does not give you a working command line. Use the clone as a
tool, as above: keep sketches in your project and render them with the
clone's CLI. Embedding sketches in your own app's build (below) is untested
outside this repository and Bee Box.

## Putting a sketch on a page

<!--
KNOWS: how to run a sketch headless.
LEAVE THEM KNOWING: the same sketch runs in a browser; two ways in (a React
component, or mountSketch for anything else); one line each, then USING.md.
-->

The simplest page is the one `cli page` builds. Inside an app with its own
build, a sketch mounts with `<SketchFigure module={sketch} />` from
`@ianb/dapple/react`, or `mountSketch(element, { module })` from
`@ianb/dapple/browser` without React. Details:
[USING.md](./USING.md#react-figure-react).

## Experimental, and a work in progress

<!--
KNOWS: enough to use it.
LEAVE THEM KNOWING: what to expect, honestly. The API changes often, and
agents cope with that because of strict types. Head-to-head tests have not
shown a clear advantage over established libraries. If they want something
mature that models already know, PixiJS.
-->

The API changes often: names, options and message shapes move as agents'
work shows what is missing or awkward. That is the cost. The other side is
that a coding agent handles these changes cleanly. Dapple and the sketches
it type-checks are strictly typed, so a change that affects a sketch shows
up as type errors that point at each place to fix, rather than as a picture
that silently goes wrong. Every change is listed in
[CHANGELOG.md](./CHANGELOG.md), and migration notes for the larger ones are
in [migrations/](./migrations/).

**Head-to-head, it has not shown a clear advantage.** In November 2026,
fresh agents built the same five small pieces (a worksheet, a Fourier
drawing, a stacking game, a walking creature and a watercolor dusk scene)
in Dapple and in D3, p5.js and PixiJS. Every build finished and ran at 60
frames per second. Dapple cost more on every piece: 1.4 to 2.7 times the
tokens, since the models already know the other libraries and Dapple's docs
must be read each time. A blind judge from another model family ranked
Dapple first on none of the pieces; viewed live, the painterly dusk scene
was judged at least as good as PixiJS's and better than p5.js's. Reading
the code, Dapple's helpers (input, clock, sound, gait, paint) made three of
the five pieces the easiest to build well. The full write-up is
[in the Bee Box repository](https://github.com/ianb/beebox/blob/f80467fce387fdfcf4577b0397dea491c36d149e/research/canvas-loop-head-to-head/README.md).

So Dapple is an experiment as much as a library. **If you want canvas
drawing like it, mature and already known to models from their training,
PixiJS is the best option** from our rough analysis. Where the output is a
chart, a diagram or a document (SVG or HTML) rather than a canvas, D3 or
plain HTML has distinct advantages of its own: accessibility, text that can
be selected and searched, and the browser's own layout.

## Where to go next

<!--
KNOWS: everything above.
LEAVE THEM KNOWING: where each kind of detail lives. A plain map.
-->

- [docs/start.md](./docs/start.md): writing a sketch (start here).
- [USING.md](./USING.md): the CLI, events files, captures, and the React figure.
- [Examples](https://ianb.github.io/dapple/examples.html): one small sketch per
  feature, in [src/examples/](./src/examples/).
- [RENDERER.md](./RENDERER.md): the renderer's contract, for work on Dapple itself.
- [AGENTS.md](./AGENTS.md): how agents work in this repository.

## License

MIT. See [LICENSE](./LICENSE).
