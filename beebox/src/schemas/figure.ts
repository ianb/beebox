/**
 * Figure card schema — small, embeddable, parameterized interactives.
 *
 * A figure is an interactive graphic (a p5.js sketch, three.js scene, D3/SVG
 * graphic, or dapple figure) embedded to demonstrate one thing. The
 * card's markdown body describes what the figure demonstrates; the runnable
 * source is a `.ts` file in the card's attach scope, pointed to by the
 * `entry` field. The frontend compiles that source with the existing esbuild
 * view compiler and mounts it through a per-runtime harness (p5 instance mode
 * into a `<div>`, dapple's `mountFigure`, etc.).
 *
 * See plan:figure-card-type and
 * plan:dapple-figure for the full design.
 */

import { body, cardSchema, renderFrontmatterBlock, type InferCardFields } from "../exports/cards.js";
import { z } from "zod";

export const FigureRuntime = z.enum(["p5js", "three", "d3", "dapple"]);
export type FigureRuntimeType = z.infer<typeof FigureRuntime>;

/** A declared embed parameter: supplied via the embed link's query string. */
const FigureParam = z.object({
  name: z.string(),
  type: z.enum(["string", "number", "boolean"]),
  description: z.string().optional(),
  default: z.union([z.string(), z.number(), z.boolean()]).optional(),
});

export const FigureSchema = cardSchema("figure", {
  brief: "A small interactive graphic",
  description: "A small embeddable interactive graphic (p5.js/three.js/D3/dapple) demonstrating one thing; source lives in the attach scope",
  category: "authored",
  fields: {
    runtime: FigureRuntime,
    entry: z.string(),
    data: z.record(z.string(), z.unknown()).optional(),
    params: z.array(FigureParam).optional(),
    body: body(z.string()),
  },
  instructions: `# Figure Cards

A figure is a small, embeddable interactive graphic that demonstrates one
thing — a p5.js sketch, a three.js scene, a D3/SVG graphic, or a dapple
figure.

The card's **markdown body describes what the figure demonstrates** (its
intent). The **runnable code does not live in the body** — it lives in a
\`.ts\` file inside the card's attach scope, and the \`entry\` field points to
it.

## Making a good figure usable

Whatever a figure is for, these make it usable and clear:

- **One clear focus.** Show one thing; resist cramming. Clarity beats completeness.
- **Signal the affordances.** What's interactive should *look* interactive — a draggable part, a slider, a button should read as such (visible handles, hover cues), not blend into the scene.
- **Tell the viewer what to do.** A short on-figure instruction ("drag the H⁺ to the base", "click a category") removes the guesswork; don't rely on the viewer discovering the interaction.
- **Key what isn't self-evident.** If colors, symbols, or marks carry meaning, include a small legend; if it responds to the keyboard, name the keys.
- **Legible and unclipped.** Readable text, enough contrast, no overlapping or garbled labels; lay it out so nothing is clipped. Match the box's quiet visual style — no decorative noise.
- **Fit the container.** A dapple figure has a fixed \`size\` and shrinks to fit (see below). Other figures: size from \`mount.clientWidth\` (fall back if 0, e.g. \`|| 360\`), watch it with a \`ResizeObserver\` (disconnect in teardown), and derive layout from the current canvas size — never a fixed pixel width or a \`size\` param. Give DOM controls \`width: 100%\`. A figure must work at phone width (~390px).
- **Respect reduced motion.** When \`matchMedia("(prefers-reduced-motion: reduce)").matches\`, draw one still frame and do not start an animation loop (p5: \`p.noLoop()\` in setup; three: render once and skip \`requestAnimationFrame\`; dapple: declare \`motion: true\` in \`accepts\` and read \`u.reducedMotion\`). The starters already do this. A dapple figure that declares no time, or requests it only while moving, costs nothing at rest.
- **Verify it renders before you call it done.** Open it and screenshot it: confirm it renders, the controls and instructions are visible, and nothing is clipped.

## Frontmatter

- \`runtime:\` — one of \`p5js\`, \`three\`, \`d3\`, \`dapple\`. Selects the mount harness. (p5js for canvas sketches & animation, three for 3D scenes, d3 for data-driven SVG — including node-link graphs, dapple for deterministic figures with auto-generated controls and a headless verify loop.)
- \`entry:\` — **required.** Path to the source, e.g. \`attach/sketch.ts\`
  (resolved in the card's \`<basename>.attach/\` scope, like any \`attach/\`
  ref).
- \`data:\` — optional free-form object of author config the sketch can read.
  Custom top-level frontmatter keys are stripped on load, so script config
  must live under \`data\`, not as loose keys.
- \`params:\` — optional declared embed parameters, each
  \`{name, type, description?, default?}\`. Values are supplied by the embed
  link's query string, not by the card itself.

## The source (\`entry\`)

The \`entry\` module is authored in the runtime's own style (not React) and
**default-exports \`(lib, { mount, figure }) => teardown\`**:

- \`lib\` — the runtime library (\`p5\` / \`three\` / \`d3\`), provided by the
  harness. **Do not import it** — it arrives as this argument.
- \`mount\` — the DOM element to render into.
- \`figure\` — \`{ params, data, meta, file }\`: the coerced embed \`params\`,
  the card's \`data\`, the validated frontmatter \`meta\`, and \`file\` helpers
  for loading box files.
- **Return a teardown function** (or nothing). It is required for runtimes
  that hold resources: p5 needs \`instance.remove()\`, three needs animation-
  frame cancellation + disposal, D3 needs listener/DOM cleanup.
- **The browser blocks** scripts from other sites, \`eval\` and \`new Function\`.
  So these fail: \`d3.csv\`, \`d3.tsv\` and \`d3.csvParse\` (load the text and use
  \`d3.csvParseRows\`), p5 shaders written in JavaScript (write GLSL), and
  Three.js Draco, KTX2 and Meshopt decoders.

\`\`\`ts
// attach/sketch.ts  (p5js)
export default function (p5, { mount, figure }) {
  const width = () => Math.min(mount.clientWidth || 360, 640);
  const instance = new p5((p) => {
    p.setup = () => p.createCanvas(width(), Math.round(width() * 0.75));
    p.draw = () => { /* derive layout from p.width / p.height, not a constant */ };
  }, mount);
  const ro = new ResizeObserver(() => {
    if (instance.width !== width()) instance.resizeCanvas(width(), Math.round(width() * 0.75));
  });
  ro.observe(mount);
  return () => { ro.disconnect(); instance.remove(); };
}
\`\`\`

## Embedding

Embed a figure inline in a card or document body with the **image/embed
syntax** — \`![caption](…figure.card)\` (a plain box path, like an image) —
passing parameters in the query string. It renders frameless (just the figure)
in place. A plain \`[label](…figure.card)\` link (no \`!\`) stays a navigable
link, not an embed.

    ![caffeine](/_content/figures/Molecule.figure.card?molecule=H2O2)

The sketch reads those values from \`figure.params\`; the caption (alt text)
shows beneath the figure.

## dapple figures

**Read \`dapple.md\` whole before writing** (in the engine's reference docs,
\`node_modules/beebox/box-docs/\`): one complete figure, the loop, and an
index naming the topic file (\`dapple-<topic>.md\`) for each feature. Worked
examples, one per technique, are in \`dapple-examples.md\`. This section has
only what a box adds.

### The figure directory

For \`runtime: dapple\` the card's attach folder is the figure directory:

- \`attach/figure.ts\`: the entry (\`entry: attach/figure.ts\`). dapple's
  contract: named exports \`draw\`, and as needed \`accepts\`, \`size\`, \`init\`,
  \`update\`, \`wake\`, \`images\`, \`sound\`, \`summary\`.
- \`attach/inputs.json\`: the scripted inputs \`bbx figure run\` plays; the
  figure's standing check.
- \`attach/dapple.json\`: the manifest. You write \`title\` and \`description\`
  (the figure's accessible description: say what it shows and what to do);
  \`bbx figure run <card> --manifest\` writes the generated fields. Rerun it
  when a run warns \`stale dapple.json\`.

Beneath the named exports the entry has one line, the figure factory:

\`\`\`ts
export default (dapple, { mount, figure }) =>
  dapple.mountFigure(mount, { initialParams: figure.params });
\`\`\`

Bee Box supplies the module (the entry's named exports), the manifest and the
renderer; the factory normally passes none of them. One exception: a figure
whose size or list of options depends on the embed link builds its module in
the factory, \`module: { ...exports, size: sizeFor(figure.params) }\`, listing
every export the figure has (\`wake\` too). \`bbx figure run\` still runs the
named exports, so check such a figure in the app as well. \`mount\` and \`figure\` are as for
other runtimes; \`figure.file\` is read-only, so a figure that must save lives
inside a view. Other \`mountFigure\` options (\`autoplay\`, \`seed\`, \`panel\`,
\`transport\`, \`onParamsChange\`, \`onEvent\`, \`onError\`) are in
\`dapple-embed-html.md\`.

### What a box adds to dapple's rules

- **A figure receives only what \`accepts\` declares.** No \`time\`: no ticks.
  No pointer kind, key, or param: no such message or value. \`seed: true\` for
  randomness, \`clock: "date"\` for the reader's date (\`u.clock.date\`),
  \`motion: true\` for \`u.reducedMotion\`. An animated figure that comes to
  rest declares \`time: "request"\` and exports \`wake\`.
- **\`import type\` only from \`@ianb/dapple\` itself**: the package is not
  resolvable inside a box, so a value import from it fails the compile. The
  runtime API arrives as the factory's \`dapple\` argument.
- **The pure helper modules are the exception**: import values from
  \`@ianb/dapple/motion\`, \`/random\`, \`/geometry\`, \`/color\`, \`/creature\`,
  \`/pixel\` and \`/regions\`, in the entry or in shared box code it imports.
  \`dapple-motion.md\`, \`-helpers.md\`, \`-pixel-art.md\` and \`-regions.md\`
  describe each. Angles are degrees everywhere in dapple; only JavaScript's
  own \`Math\` functions take radians.
- **Image files (PNG, WebP, AVIF, JPEG)**: \`import photo from "./photo.png"\`
  (beside the entry) or \`"@/files/photo.png"\` (anywhere in the box) is the
  file's bytes. Declare them in \`export const images = { photo }\` and draw
  with \`d.use(d.image("photo"), x, y)\`. At most 4 MB a file and in all,
  2048 px a side; \`dapple-draw-images.md\` has the rest. Editing only the
  image needs the figure reloaded.
- **Controls come from \`accepts.params\`** (number, boolean, select, text,
  button): sliders, checkboxes, selects and buttons render automatically.
  The card-level \`params:\` field keeps its meaning (embed-query
  declarations) and maps onto \`accepts.params\` **by identical name**, so a
  param exposed both ways is declared in both:

  | \`accepts.params\` type | card \`type:\` | note |
  |---|---|---|
  | \`number\`  | \`number\`  | direct |
  | \`boolean\` | \`boolean\` | direct |
  | \`select\`  | \`string\`  | the embed value must be one of the select's \`options\` |
  | \`text\`    | \`string\`  | any text; a typed answer box when placed with \`d.control\` |
  | \`button\`  | — | carries no value; omit it from card \`params:\` |

  An embed link's \`?speed=2\` starts that slider at 2. A mismatch warns in
  the browser console and falls back to the declared default;
  \`bbx figure run\` lists card params that match nothing. Write a literal
  \`+\` in a link as \`%2B\`.
- **\`export const size = { width, height }\` is the drawing size**; the
  card's \`width\`/\`height\` do not apply. The figure scales down to fit a
  narrow column and never up. A chat or card column shows it about 560
  pixels wide and a phone about 360: design at 400 to 560 wide or keep text
  large enough to survive the shrink.
- **Keys reach the figure only after the reader clicks or tabs to it**; it
  shows corner brackets and a "Click to use keys" pill with your
  \`accepts.hint\`. The wheel (\`wheel: true\`) also arrives only after a
  click, so the page still scrolls past the figure; a pinch
  (\`pinch: true\`) arrives at once. \`dapple-input-messages.md\`, "Wheel
  and pinch".
- **A figure that declares no time draws with SVG; a timed one draws with
  WebGPU.** SVG works on every device but leaves out some effects and
  brushwork (\`dapple-svg.md\` lists what); when the first drawing needs
  one, dapple switches that figure to the GPU. If a later state needs one,
  say so in the manifest: \`"renderers": { "preferred": "gpu" }\`. On the GPU, a
  device without WebGPU shows "This figure can't draw on this device". Do not
  switch a figure to another runtime for this unless the boxholder asks.
- **Cards and buttons a reader selects or follows**: \`d.popup\` Markdown and
  \`d.buttons\` (\`dapple-html-layer.md\`), not text on the canvas.
- **What the learner does goes to the activity log** when the figure is open
  beside the chat: param changes (\`set speed = 2\`) and inputs the figure
  named with \`u.handled(name)\` (\`pressed tray-sugar\`), each with the value
  of the optional \`export function summary(model)\` (a small JSON object of
  the state after the action). Your message shows only a count;
  \`bbx chat activity\` lists them. An activity trigger (\`triggers.md\`) can
  read these entries as they land, so keep the state it needs in \`summary\`.

### Checking a dapple figure

Render it headlessly. \`bbx browser\` cannot draw dapple figures (the server has no GPU):

\`\`\`sh
bbx figure run <card path>          # or no path: every dapple figure in the box
\`\`\`

- It type-checks the entry, the files it imports and its exports against
  the figure contract, compiles it, plays \`attach/inputs.json\` with dapple's
  headless runner, and writes \`_tmp/figure-run/…/out/transcript.md\` plus an
  image of each \`snapshot\` (the last image if none ran). It prints each
  label with its image path, then warnings and errors, and exits non-zero on
  an error. Read both.
- The transcript lists \`d.log\` lines, warnings (a style that draws nothing,
  overlapping text, a character the font cannot draw), errors, and each
  scripted input with what it did: names from \`u.handled\`, \`Δmodel\` when
  the model changed, \`(unhandled)\` when nothing happened, and
  \`summary {…}\` with a \`summary\` export. An input \`accepts\` does not
  declare fails the run.
- \`inputs.json\` is a JSON array. For a figure without time it is a
  sequence: each entry acts on the drawing the last one left. For a timed
  figure entries may carry \`"tick": N\`. End with
  \`{ "type": "snapshot", "label": "…" }\`. \`dapple-contract.md\`, "Time and
  sequences", has the entry types (\`mousedown\`, \`keydown\`, \`param\`,
  \`button\`, \`wheel\`, \`pinch\`, \`advance\`, \`rest\`, \`snapshot\`).
- \`--inputs <file>\` picks another script; \`--params name=value\` starts a
  param elsewhere; \`--date YYYY-MM-DD\` sets the date; \`--ticks N\` fixes a
  timed run's length; \`bbx figure run --help\` for the rest.
- A \`<user-selection>\` with a \`render\` attribute is a point the user clicked in
  a figure: run that command (\`bbx figure run --at <file>\`) and look at the image
  before you edit. It draws the figure as it was at the click, the point ringed.
- To show a change: before you edit, run with \`--out _tmp/cmp/<topic>-before\`;
  after, with \`--out _tmp/cmp/<topic>-after\` (same inputs, params, date).
  \`bbx figure diff <before> <after>\` matches snapshots by label; look at
  each changed pair.
- Code outside the default export runs in Node: keep \`window\`, \`document\`
  and \`matchMedia\` inside the factory.
- A type error in a file several figures import prints once, after the
  figures. \`bbx figure run --lib\` type-checks \`src/lib/\` on its own.

### Sharing code and data between figures and views

Put code and data that more than one figure or view uses in \`src/lib/\` at
the box root, and import it with \`@/\`, which is the box root from any
figure or view however deep, and survives \`bbx mv\` of the card:
\`import { atomColor } from "@/src/lib/chem"\`,
\`import elements from "@/src/lib/elements.json"\`. A relative path out of a
card's attach folder breaks when the card moves; \`bbx mv\` does not rewrite
code. Each import is bundled into the importer, so an edit reaches every
figure and view that imports it. Code a dapple figure imports must stay
pure: no module-level \`let\` (state belongs in the model), and no \`Math.random\`
or \`Date\` (calling either during a \`bbx figure run\` stops it with an error; the
date is \`u.clock.date\`). React components cannot be drawn on a canvas, so a view
shows a figure by embedding the figure card:
\`<CardRef cardRef="…" params={…} embed caption="…" />\` from \`beebox/view-widgets\`.`,
});

export type FigureFields = InferCardFields<typeof FigureSchema>;

const RUNTIME_LABEL: Record<FigureRuntimeType, string> = {
  p5js: "p5.js sketch",
  three: "three.js scene",
  d3: "D3/SVG graphic",
  "dapple": "dapple",
};

/**
 * Starter embed `params`, declared only for runtimes whose starter has real
 * domain parameters to expose. The p5/three/d3 starters size themselves from
 * the container (no `size` param — see the schema instructions' "Fit the
 * container" guidance), so they scaffold no `params`; `params` stays reserved
 * for domain parameters an author declares deliberately. The dapple
 * starter's value-bearing module params are `speed` (number), `show-ring`
 * (boolean), and `tone` (select → card `string`, its default among the
 * select's options) — every one maps onto a real module param (an unmatched
 * card param warns on every mount — see the schema instructions' vocabulary
 * table). Its `spin` button is not embed-controllable, so it is omitted.
 */
const FIGURE_TEMPLATE_PARAMS: Partial<Record<FigureRuntimeType, Array<Record<string, unknown>>>> = {
  "dapple": [
    { name: "speed", type: "number", default: 4 },
    { name: "show-ring", type: "boolean", default: true },
    { name: "tone", type: "string", default: "sky" },
  ],
};

/** The entry file a starter scaffolds into the attach scope: a dapple figure directory's is `figure.ts`. */
export const FIGURE_ENTRY_FILE: Record<FigureRuntimeType, string> = {
  p5js: "sketch.ts",
  three: "sketch.ts",
  d3: "sketch.ts",
  "dapple": "figure.ts",
};

/**
 * Generate a starter figure card. The body is a short description; the runnable
 * code is scaffolded separately into the attach scope (see
 * {@link figureStarterSketch}). Embed `params` are declared only for runtimes
 * with real domain parameters to expose (see {@link FIGURE_TEMPLATE_PARAMS}).
 */
export function createFigureTemplate(input: { runtime: FigureRuntimeType; title?: string }): string {
  const templateParams = FIGURE_TEMPLATE_PARAMS[input.runtime];
  const fields: Record<string, unknown> = {
    runtime: input.runtime,
    entry: `attach/${FIGURE_ENTRY_FILE[input.runtime]}`,
    ...(templateParams !== undefined ? { params: templateParams } : {}),
  };
  if (input.title !== undefined && input.title !== "") {
    fields["title"] = input.title;
  }
  const description = `A ${RUNTIME_LABEL[input.runtime]} figure. Describe what it demonstrates here; the runnable code lives in \`attach/${FIGURE_ENTRY_FILE[input.runtime]}\`.\n`;
  return renderFrontmatterBlock(fields, description);
}
