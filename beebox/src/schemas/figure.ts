/**
 * Figure card schema — small, embeddable, parameterized interactives.
 *
 * A figure is an interactive graphic (a p5.js sketch, three.js scene, D3/SVG
 * graphic, or canvas-loop TEA sketch) embedded to demonstrate one thing. The
 * card's markdown body describes what the figure demonstrates; the runnable
 * source is a `.ts` file in the card's attach scope, pointed to by the
 * `entry` field. The frontend compiles that source with the existing esbuild
 * view compiler and mounts it through a per-runtime harness (p5 instance mode
 * into a `<div>`, canvas-loop's `mountSketch`, etc.).
 *
 * See plan:figure-card-type and
 * plan:canvas-loop-figure for the full design.
 */

import { body, cardSchema, renderFrontmatterBlock, type InferCardFields } from "../exports/cards.js";
import { z } from "zod";

export const FigureRuntime = z.enum(["p5js", "three", "d3", "canvas-loop"]);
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
  description: "A small embeddable interactive graphic (p5.js/three.js/D3/canvas-loop) demonstrating one thing; source lives in the attach scope",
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
thing — a p5.js sketch, a three.js scene, a D3/SVG graphic, or a canvas-loop
TEA sketch.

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
- **Fit the container.** A canvas-loop figure has a fixed \`canvas\` size and shrinks to fit (see below). Other figures: size from \`mount.clientWidth\` (fall back if 0, e.g. \`|| 360\`), watch it with a \`ResizeObserver\` (disconnect in teardown), and derive layout from the current canvas size — never a fixed pixel width or a \`size\` param. Give DOM controls \`width: 100%\`. A figure must work at phone width (~390px).
- **Respect reduced motion.** When \`matchMedia("(prefers-reduced-motion: reduce)").matches\`, draw one still frame and do not start an animation loop (p5: \`p.noLoop()\` in setup; three: render once and skip \`requestAnimationFrame\`; canvas-loop: \`autoplay: false\`). The starter sketches already do this. A canvas-loop figure whose model stops changing stops redrawing, so a still one costs little.
- **Verify it renders before you call it done.** Open it and screenshot it: confirm it renders, the controls and instructions are visible, and nothing is clipped.

## Frontmatter

- \`runtime:\` — one of \`p5js\`, \`three\`, \`d3\`, \`canvas-loop\`. Selects the mount harness. (p5js for canvas sketches & animation, three for 3D scenes, d3 for data-driven SVG — including node-link graphs, canvas-loop for deterministic TEA sketches with auto-generated controls and a headless verify loop.)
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

## canvas-loop figures (deterministic TEA sketches)

For \`runtime: canvas-loop\` the entry is a **TEA sketch module** — canvas-loop's
Elm-style contract: named exports \`params\`/\`init\`/\`update\`/\`draw\` (+ optional
\`canvas\`) — plus a one-line default figure factory beneath them:

\`\`\`ts
export default (cl, { mount, figure }) =>
  cl.mountSketch(mount, { module: { params, init, update, draw }, initialParams: figure.params });
\`\`\`

- **The module literal lists only the exports you declared.** \`params\` and
  \`canvas\` are both optional (defaults: no controls, 400×300), and
  \`initialParams\` only applies to params the module declares.

- **A sketch that reads keys exports \`keys\`:**
  \`export const keys: KeysDecl = { use: [" ", "ArrowUp"], hint: "Hold Space to fly" }\`
  (exact \`KeyboardEvent.key\` values: space is \`" "\`; or \`use: "all"\`).
  The figure shows that it takes keys (corner brackets and a small "Click to
  use keys" pill over it); keys reach \`update\` only once the person clicks
  or tabs to it, when the pill shows your hint, and Esc leaves. If a
  \`v.control\` input sits in the bottom-left corner, move the pill with
  \`hintCorner: "bottom-right"\` (or a top corner). Without the export, no key reaches the sketch. The named export
  is enough: the module literal need not list it.

- **A sketch that pans or zooms exports \`gestures\`:**
  \`export const gestures: GesturesDecl = { use: ["wheel", "pinch"], hint: "Scroll to move, pinch to zoom" }\`.
  A pinch reaches \`update\` as \`{ type: "pinch", x, y, scale }\`; the wheel as
  \`{ type: "wheel", x, y, dx, dy }\`, only after a click on the figure, as keys
  do. Without the export neither arrives. Write the hint once, in \`keys\` or \`gestures\`.

- **\`import type\` ONLY** from \`@ianbicking/canvas-loop\` itself — the package
  is not resolvable inside a box, so a value import from it fails the compile
  (type-only imports are erased). The runtime API arrives as the factory's
  \`cl\` argument.
- **The pure helper modules are the exception**: import their values from
  \`@ianbicking/canvas-loop/motion\` (time in seconds from \`msg.t\`: spans,
  waves, walks, springs, easing), \`/random\` (\`hash\`, \`rng\`, \`noise1\`),
  \`/geometry\` (\`wobble\`, \`ring\`, \`polar\`, \`dist\`), \`/color\` (\`oklch\`,
  \`mix\`, \`shift\`, \`toSrgb\`), \`/creature\` (\`walkGait\`, \`blink\`, \`breath\`,
  \`sway\`, \`strike\`, \`trail\`) and \`/pixel\` (\`ramp\`, \`rampShader\`,
  \`snapShader\`, \`gray\`), in the entry or in shared box code it imports.
  \`canvas-loop-motion.md\`, \`-helpers.md\` and \`-pixel-art.md\` describe each.
- **Image files (PNG, WebP, AVIF, JPEG)**: \`import photo from "./photo.png"\` (beside the
  entry) or \`"@/files/photo.png"\` (anywhere in the box) is the file's bytes. Declare them in
  \`export const images = { photo }\`, add \`images\` to the factory's module literal
  (\`module: { params, images, init, update, draw }\`), and draw with \`v.place(v.image("photo"), x, y)\`.
  At most 4 MB a file and in all, 2048 px a side; \`canvas-loop-draw-images.md\` has the rest.
  Editing only the image needs the figure reloaded.
- **A large part that never moves (a map's ground) is a \`stills\` export**, drawn live until
  \`bbx figure stills <card>\` builds its tiles (after each edit; \`--check\` reports). See \`canvas-loop-stills.md\`.
- **Interactive controls come from the module's \`export const params\`**
  (canvas-loop's declaration: number/boolean/select/trigger) — sliders,
  checkboxes, selects, and trigger buttons render automatically.
- The card-level \`params:\` field keeps its usual meaning — embed-query
  declarations — and maps onto module params **by identical name**. A param
  exposed both ways is declared in both vocabularies:

  \`\`\`yaml
  # card frontmatter: the embed-query declaration
  params:
    - { name: speed, type: number, default: 1 }
  \`\`\`

  \`\`\`ts
  // module: the control declaration the boxholder sees
  export const params = { speed: { type: "number", min: 0, max: 5, default: 1 } } as const satisfies ParamsDecl;
  \`\`\`

  An embed link's \`?speed=2\` then starts that slider at 2.
- **The two vocabularies differ — map deliberately.** The card \`params:\` type
  is one of \`string\`/\`number\`/\`boolean\` only (the card schema enforces this);
  the module \`params\` type is \`number\`/\`boolean\`/\`select\`/\`text\`/\`trigger\`. Bridge
  them by this table (a mismatch warns in the browser console and falls back
  to the declared default, so get it right):

  | module param | card \`type:\` | note |
  |---|---|---|
  | \`number\`  | \`number\`  | direct |
  | \`boolean\` | \`boolean\` | direct |
  | \`select\`  | \`string\`  | the embed value must be **one of the select's \`options\`** |
  | \`text\`    | \`string\`  | any text (a formula, an equation, a question); a typed answer box when placed |
  | \`trigger\` | — | **not embed-controllable** (a trigger carries no value); omit it from card \`params:\` |

  A card param matching no module param (or declared for a \`trigger\`) sets
  no control; its value still reaches the factory as \`figure.params\`.
  \`bbx figure run\` lists such params in its warnings.
- **Text from the link or typed by the learner is a \`text\` param**:
  \`{ type: "text", default: "", placeholder?, multiline?, maxLength? }\`.
  Place it with \`v.control(name, box)\` for a real text box over the canvas
  (paste, keyboard and screen readers work); each edit arrives as a \`param\`
  msg and in \`u.params\`. Write a literal \`+\` in a link as \`%2B\`
  (\`?equation=2H2%2BO2-%3E2H2O\`): a bare \`+\` arrives as a space.
- **\`export const canvas = { width, height }\` is authoritative for the drawing
  size** — the card's \`width\`/\`height\` fields don't apply to canvas-loop figures.
  The figure scales down to fit a narrow column, keeping its aspect ratio, and
  never scales up. A chat or card column shows it about 560 pixels wide and a
  phone about 360, so design at about 400 to 560 wide or keep text large enough
  to survive the shrink. To size labels and hit areas to their text, measure in
  \`update\` with \`u.textBounds\` / \`u.textWidth\`.
- **Read \`canvas-loop.md\` whole before writing** (in the engine's reference
  docs, \`node_modules/beebox/box-docs/\`): the
  contract, the core rules and an index naming the topic file
  (\`canvas-loop-<topic>.md\`) for each feature: styles, text, layout, pictures,
  input, sound, motion, brushes, effects, lighting. Worked examples, one per
  technique, are in \`canvas-loop-examples.md\`.
- **canvas-loop figures draw with WebGPU.** A device without it shows "This
  figure can't draw on this device" in place of the figure. Do not switch a
  figure to another runtime for this unless the boxholder asks.
- **"This figure is being updated"** in a figure's place means it was written
  for the earlier canvas-loop. \`bbx figure run <card>\` names each removed
  call and what replaces it; rewrite the sketch until the run is clean. A
  line \`msg.type "mousedown" was removed\` means the sketch uses the old
  message names: \`canvas-loop-msg-categories.md\` has the mechanical
  migration; \`msg.type "html" was added\` asks for \`case "html":\`.
- **Cards and buttons a reader selects or follows**: \`v.popup\` Markdown and
  \`v.buttons\` (\`canvas-loop-html-layer.md\`), not text on the canvas.

### The factory's arguments

The default export is called as \`(cl, { mount, figure })\`, with \`mount\`
and \`figure\` as for other runtimes. \`cl\` is canvas-loop's browser API:
\`cl.mountSketch(mount, options)\` with \`module\`, \`initialParams\`, \`autoplay\`,
\`seed\`, \`today\`, \`panel\`, \`transport\`, \`onParamsChange\`, \`onEvent\`,
\`onError\`. \`figure.file\` is read-only; a figure that must save lives inside
a view. The sketch reads the date as \`u.today\` (the reader's local date), not from the factory.

What the learner does in a figure open beside the chat goes to the activity
log as \`explored\` entries, as a view's calls do: param changes
(\`set speed = 2\`) and inputs the sketch acknowledged with \`u.handled(name)\`
(\`pressed tray-sugar\`). Name what \`update\` handles with \`u.handled\`, and
that is what you read. Each entry carries the value of the sketch's optional
\`export function activity(model)\` (a small JSON object of the state after
the action), so the log can say what the learner built, not only what they
pressed. Your message shows only a count; \`bbx chat activity\` lists them.
An activity trigger (\`triggers.md\` in the box docs) can read these entries
as they land and answer at once, so keep the state it would need in
\`activity(model)\`.

### Checking a canvas-loop figure

Render it headlessly. \`bbx browser\` cannot draw canvas-loop figures (the server has no GPU):

\`\`\`sh
bbx figure run <card path>          # or no path: every canvas-loop figure in the box
\`\`\`

- It type-checks the entry, the files it imports, and its exports against
  the sketch contract, then compiles the entry, runs it with canvas-loop's own headless runner and
  writes \`_tmp/figure-run/…/out/transcript.md\` plus an image of each frame with a \`snapshot\` (the last frame if
  none ran; a frame identical to the capture before it reuses that PNG), and prints each label with its image path. Read both.
- The transcript lists \`v.log\` lines, warnings (a style that draws nothing,
  text that overlaps other text, a character the font cannot draw), errors, and
  each scripted input with what it did: \`pointer down (200,150) → pressed\`
  (names from \`u.handled\`), \`Δmodel\` when the model changed, \`(unhandled)\`
  when nothing happened. With an \`activity\` export, each handled input adds
  \`activity {…}\`: the data the log would get. The command prints the warnings and errors and exits
  non-zero on an error.
- Script input with an events file beside the entry,
  \`<entry stem>-events.json\`; it is used automatically and is the figure's
  standing check. \`--events <file>\` picks another; \`--params name=value\` starts a
  param elsewhere; \`--date YYYY-MM-DD\` sets \`u.today\`; \`bbx figure run --help\` for the rest.
- Per change, add or reuse a labeled \`snapshot\` for what you change, and look at the 1–3
  labeled snapshots that show it. To show a change, before you edit run
  \`bbx figure run <card> --events <file> --out _tmp/cmp/<topic>-before\`; after the edit, run it
  again with \`--out _tmp/cmp/<topic>-after\` (same events, params, date). If either failed, fix it first.
  \`bbx figure diff <before> <after>\` then matches snapshots by label; look at each changed pair's views.
- Code outside the default export runs in Node: keep \`window\`, \`document\`
  and \`matchMedia\` inside the factory.
- A type error in a file several figures import prints once, after the
  figures. \`bbx figure run --lib\` type-checks \`src/lib/\` on its own.

The events file is a JSON array; all events for frame N run, in file order,
before frame N's draw (canvas coordinates, 60 frames a second):

\`\`\`json
[
  { "frame": 6, "type": "mousedown", "x": 200, "y": 150 },
  { "frame": 8, "type": "mouseup", "x": 200, "y": 150 },
  { "frame": 30, "type": "param", "name": "speed", "value": 2.5 },
  { "frame": 40, "type": "keydown", "key": "r" },
  { "frame": 50, "type": "trigger", "name": "reset" },
  { "frame": 55, "type": "snapshot", "label": "after reset" }
]
\`\`\`

Input types are \`mousedown\`, \`mouseup\`, \`mousemove\`, \`mouseleave\` (no
position), \`keydown\`, \`keyup\` (a key the \`keys\` export does not declare
still runs, with a warning); each reaches \`update\` as a \`pointer\` or \`key\`
message with its phase. \`wheel\` (\`x\`, \`y\`, \`dx\`, \`dy\`) and \`pinch\` (\`target\`,
\`scale\`) lines script gestures; one \`gestures\` does not declare fails the run;
\`param\` and \`trigger\` names must be declared in the module's \`params\`;
\`snapshot\` captures that frame.

### Sharing code and data between figures and views

Put code and data that more than one figure or view uses in \`src/lib/\` at
the box root, and import it with \`@/\`, which is the box root from any
figure or view however deep, and survives \`bbx mv\` of the card:
\`import { atomColor } from "@/src/lib/chem"\`,
\`import elements from "@/src/lib/elements.json"\`. A relative path out of a
card's attach folder breaks when the card moves; \`bbx mv\` does not rewrite
code. Each import is bundled into the importer, so an edit reaches every
figure and view that imports it. Code a canvas-loop figure imports must stay
pure: no module-level \`let\` (state belongs in the model), and no \`Math.random\`
or \`Date\` (calling either during a \`bbx figure run\` stops it with an error; the
date is \`u.today\`). React components cannot be drawn on a canvas, so a view
shows a figure by embedding the figure card:
\`<CardRef cardRef="…" params={…} embed caption="…" />\` from \`beebox/view-widgets\`.`,
});

export type FigureFields = InferCardFields<typeof FigureSchema>;

const RUNTIME_LABEL: Record<FigureRuntimeType, string> = {
  p5js: "p5.js sketch",
  three: "three.js scene",
  d3: "D3/SVG graphic",
  "canvas-loop": "canvas-loop TEA sketch",
};

/**
 * Starter embed `params`, declared only for runtimes whose starter has real
 * domain parameters to expose. The p5/three/d3 starters size themselves from
 * the container (no `size` param — see the schema instructions' "Fit the
 * container" guidance), so they scaffold no `params`; `params` stays reserved
 * for domain parameters an author declares deliberately. The canvas-loop
 * starter's value-bearing module params are `speed` (number), `show-ring`
 * (boolean), and `tone` (select → card `string`, its default among the
 * select's options) — every one maps onto a real module param (an unmatched
 * card param warns on every mount — see the schema instructions' vocabulary
 * table). Its `reset` trigger is not embed-controllable, so it is omitted.
 */
const FIGURE_TEMPLATE_PARAMS: Partial<Record<FigureRuntimeType, Array<Record<string, unknown>>>> = {
  "canvas-loop": [
    { name: "speed", type: "number", default: 1 },
    { name: "show-ring", type: "boolean", default: true },
    { name: "tone", type: "string", default: "sky" },
  ],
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
    entry: "attach/sketch.ts",
    ...(templateParams !== undefined ? { params: templateParams } : {}),
  };
  if (input.title !== undefined && input.title !== "") {
    fields["title"] = input.title;
  }
  const description = `A ${RUNTIME_LABEL[input.runtime]} figure. Describe what it demonstrates here; the runnable code lives in \`attach/sketch.ts\`.\n`;
  return renderFrontmatterBlock(fields, description);
}
