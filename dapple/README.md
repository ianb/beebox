# Dapple

A drawing library for AI agents: interactive figures, explainers, toys and
maps, and images that look painted, with brushes, paper, light, motion and
sound, on WebGPU.

Dapple was written by AI coding agents and is meant to be used by them. A
person directed the work and judged the results; the code, the docs and the
tests are the agents' work. (Whether it suits people writing code by hand is
untested.)

**See a gallery of examples: [dappledraw.dev](https://dappledraw.dev/)**

<p>
<a href="https://dappledraw.dev/gallery/thimble-quay.html"><img src="https://dappledraw.dev/gallery/thimble-quay.png" alt="Thimble Quay: a canal town in thick painted strokes" height="180"></a>
<a href="https://dappledraw.dev/gallery/pendulum-lab.html"><img src="https://dappledraw.dev/gallery/pendulum-lab.png" alt="Pendulum lab: time a pendulum's swings and plot period against length" height="180"></a>
<a href="https://dappledraw.dev/gallery/coded-and-generated.html"><img src="https://dappledraw.dev/gallery/coded-and-generated.png" alt="Coded village, generated figures: a girl and a llama before a hillside village" height="180"></a>
</p>

## Why it exists

An agent writing drawing code can check what it drew, but it is hard: it
has to drive a browser, wait for frames and take screenshots, and two tries
rarely show the same moment. Dapple makes that loop easy:

- **One command, a readable result.** A run renders a figure headless and
  writes a transcript: tick-tagged log lines with the snapshots
  inline as images, which the agent reads like any other file.
- **Deterministic.** Figures follow [the Elm Architecture](https://guide.elm-lang.org/architecture/):
  a model, an `update` that folds in each message, and a `draw` that turns
  the model into an image. Fixed ticks and seeded randomness let you
  replay the same inputs. The examples checker compares two runs.
- **Tools for the loop.** Scripted clicks, drags and keys, with the
  transcript saying what each one hit and did; contact sheets of chosen
  snapshots; enlarged crops; before-and-after diffs; checkpoints that record
  how a drawing developed; and warnings that name the fix when a tick costs
  too much. A script of inputs is a test, a bug report and a demo at once.

The second goal is a look that is less digital. Agents' drawings tend toward
flat vector shapes; Dapple gives them brushes, paper, paint effects, lighting
and helpers for motion and figures, so they can draw in very different
styles.

The same figure then runs live in a browser, with its controls, as a page or
embedded in an app.

## What a figure looks like

Write `figure.ts` in its own directory. Declare the inputs it needs in
`accepts`. An empty or omitted `accepts` means a still figure. A still
illustration needs only `draw`, which returns the drawing. Add `init` for
an initial model. If the figure receives messages, export `update` to fold
each one into the model. Export `wake` exactly when `accepts.time` is
`"request"` to say when the next tick is due.

```ts
import type { AcceptsDecl, Msg, RootDrawing, DrawTools } from "@ianb/dapple";

export const accepts = { time: "always" } as const satisfies AcceptsDecl;
export const size = { width: 480, height: 240 };

interface Model {
  t: number;
}

export function init(): Model {
  return { t: 0 };
}

export function update(_model: Model, msg: Msg<typeof accepts>): Model {
  return { t: msg.t };
}

const INKS = ["#1d2a44", "#b0563a", "#2f6b3a"];

export function draw(d: DrawTools, model: Model): RootDrawing {
  const waves = INKS.map((stroke, i) => {
    const y = 70 + i * 50;
    const points = [0, 1, 2, 3, 4].map((k): [number, number] => {
      const lift = 18 * Math.sin(model.t * 1.5 + k + i);
      return [40 + k * 100, y + lift];
    });
    // A seed keeps each stroke's bristles the same as its points move.
    const gesture = { seed: i + 1 };
    const brush = { brush: "bristle", gesture, strokeWidth: 16, stroke } as const;
    return d.curve(points, false, brush);
  });
  const paper = { effects: { paper: 0.25 } };
  return d.group({ ...paper, isolate: true }, [d.background("#f4efe2"), waves]);
}
```

<a href="https://dappledraw.dev/gallery/sample.html"><img src="https://dappledraw.dev/gallery/sample.png" alt="Three bristle-brush strokes on grainy paper" width="60%"></a>

## What it can draw

- **Brushes and paper**: ink, pencil, chalk, bristle, oil, gouache, wash, with
  pressure and paper grain. [Night canal](https://dappledraw.dev/gallery/night-canal.html),
  [docs/brush-strokes.md](./docs/brush-strokes.md)
- **Light**: point lights, materials and shadows. [Thimble Quay](https://dappledraw.dev/gallery/thimble-quay.html),
  [docs/light.md](./docs/light.md)
- **Effects**: blur, glow, watercolor wash, hatching, your own WGSL shaders.
  [Neon Herbarium](https://dappledraw.dev/gallery/neon-herbarium.html),
  [docs/effects.md](./docs/effects.md)
- **Motion**: springs, walks, waves, creatures that blink and breathe.
  [docs/motion.md](./docs/motion.md)
- **Large drawings**: symbols recorded once and placed each tick, and
  regions that select visible subjects and add detail as you zoom.
  [Powderhorn picture-book map](https://dappledraw.dev/gallery/powderhorn-picture-book.html),
  [docs/draw-symbols.md](./docs/draw-symbols.md), [docs/regions.md](./docs/regions.md)
- **Input and controls**: clicks that hit drawings by name, keys, wheel and
  pinch, and a panel generated from declared params.
  [docs/input-messages.md](./docs/input-messages.md), [docs/input-params.md](./docs/input-params.md)
- **Sound**: sounds chosen by what they mean (a find, a miss, a footstep),
  voiced in time with ticks. [Busy Town](https://dappledraw.dev/gallery/busy-square.html)
  plays one for each thing you find and gives each townsperson a voice.
  [docs/sound-voices.md](./docs/sound-voices.md)
- **HTML over the canvas**: a canvas is a poor place for typing, selecting
  and reading text. `d.control` places inputs at absolute canvas coordinates.
  Buttons (`d.buttons`) and Markdown cards (`d.popup`) follow transformed
  anchors. Their events come back to `update` as messages, like a click.
  [Pendulum lab](https://dappledraw.dev/gallery/pendulum-lab.html) takes
  its settings in typed fields; the [Powderhorn map](https://dappledraw.dev/gallery/powderhorn-picture-book.html)
  opens Markdown cards on whatever you click.
  [docs/input-params.md](./docs/input-params.md#inputs-over-the-canvas), [docs/html-layer.md](./docs/html-layer.md)

## Getting started

### Run it

Commands here use `dapple`. In a project with `@ianb/dapple` installed, run
`npx dapple` or `pnpm dapple` from the project root. In a checkout, run
`pnpm cli` from the repository root. For installed examples, prefix
`src/examples/` with `node_modules/@ianb/dapple/` in command arguments.

If you need a checkout, start with these steps.

```sh
git clone https://github.com/ianb/dapple.git
cd dapple
pnpm install
```

Try either example with the command and paths for your setup.

```sh
dapple run src/examples/bounce --inputs src/examples/bounce/inputs.json --out out
dapple run src/examples/lamps --moment warming --out lamps-out
```

Then read `out/transcript.md`: the run's log with its snapshots inline. You need
Node 24 and, for a checkout, [pnpm](https://pnpm.io). Headless runs need a GPU adapter: a Mac's
built-in GPU works as is; on Linux without a GPU, install Mesa's lavapipe
(`mesa-vulkan-drivers`), a software driver, which is what this site's own
build uses.

### Write a figure

Give your coding agent a prompt like this, with your own idea in the first
line:

```text
Make an animated figure of a lighthouse at night, its beam sweeping over
the waves, with a control for how foggy it is.

Use @ianb/dapple. Read node_modules/@ianb/dapple/docs/start.md whole
and open the topics its index names as you need them. In a Dapple
checkout use docs/start.md instead.
Keep the figure in this project. Refresh the manifest, render it
headless, read the transcript and inspect the snapshots. Revise until
it looks right. Build a live page and tell me where to open it.
```

For a figure in `leaves/`, the commands are

```sh
dapple manifest leaves
dapple run leaves --out out
dapple page leaves --out leaves.html
```

An untimed figure runs once and after each action. Requested time runs to rest and
continuous time defaults to 120 ticks at 60 ticks per second.
`--ticks N` runs ticks 0 through N−1. To render with a param set, pass an inputs file
(`--inputs`) holding `[{ "type": "param", "name": "fog", "value": 0.9 }]`.
[USING.md](./USING.md#inputs-file) has the rest of that format. The `page`
command builds a self-contained page that runs the figure live, with its
controls, in a browser with WebGPU (it opens from `file://`).

### From your own project

Run `dapple agent-setup` from the project root for instructions that
point future agents to the installed docs. It prints without writing.
See [the setup options](./for-agents/README.md) for the paragraph, skill
and Claude Code plugin.

With `@ianb/dapple` as a dependency, run `dapple --help` or
`dapple run leaves --out out` from your project. The launcher
loads the TypeScript source with tsx. Start with
`node_modules/@ianb/dapple/docs/start.md`. [USING.md](./USING.md#from-another-project)
shows how to link a local clone.

## Putting a figure on a page

The simplest page is the one `dapple page` builds. Inside an app with its own
build, import the module from `figure.ts` and the manifest from `dapple.json`.
A figure mounts with `<DappleFigure module={figure} manifest={manifest} />` from
`@ianb/dapple/react`, or `mountFigure(element, { module: figure, manifest })` from
`@ianb/dapple/browser` without React. Details:
[USING.md](./USING.md#react-figure-react).

## Experimental, and a work in progress

The API changes often: names, options and message shapes move as agents'
work shows what is missing or awkward. Strict types catch many changes.
A number in radians still type-checks where degrees are expected, so
compare snapshots after upgrading. Changes are listed in
[CHANGELOG.md](./CHANGELOG.md), and migration notes for the larger ones are
in [history/](./history/).

**Head-to-head, it has not shown a clear advantage.** In November 2026,
fresh agents built the same five small figures (a worksheet, a Fourier
drawing, a stacking game, a walking creature and a watercolor dusk landscape)
in Dapple and in D3, p5.js and PixiJS. Every build finished and ran at 60
frames per second. Dapple cost more on every figure: 1.4 to 2.7 times the
tokens, since the models already know the other libraries and Dapple's docs
must be read each time. A blind judge from another model family ranked
Dapple first on none of the figures; viewed live, the painterly dusk landscape
was judged at least as good as PixiJS's and better than p5.js's. Reading
the code, Dapple's helpers (input, clock, sound, gait, paint) made three of
the five figures the easiest to build well. The full write-up is
[in the Bee Box repository](https://github.com/ianb/beebox/blob/f80467fce387fdfcf4577b0397dea491c36d149e/research/canvas-loop-head-to-head/README.md).

So Dapple is an experiment as much as a library. **If you want canvas
drawing like it, mature and already known to models from their training,
PixiJS is the best option** from our rough analysis. Where the output is a
chart, a diagram or a document (SVG or HTML) rather than a canvas, D3 or
plain HTML has distinct advantages of its own: accessibility, text that can
be selected and searched, and the browser's own layout.

## Where to go next

- [docs/start.md](./docs/start.md): writing a figure (start here).
- [USING.md](./USING.md): the CLI, inputs files, captures, and the React figure.
- [Examples](https://dappledraw.dev/examples.html): one small figure per
  feature, in [src/examples/](./src/examples/).
- `RENDERER.md` in the repository: the renderer's contract, for work on Dapple itself.
- [Agent setup](./for-agents/README.md) for your project.

## License

MIT. See [LICENSE](./LICENSE).
