# Writing a dapple figure
<!-- Produced from dapple/facts/ at threshold topic; edit the base, not this file. -->

Read this file whole before writing a figure. Open a [topic](#index) only when the task needs that feature.

## The contract

Save this [pinwheel](../src/examples/pinwheel/figure.ts) as `figure/figure.ts`.
Press the wheel, Space or Blow. Strength sets the next gust's speed.

```ts
// A gust spins a paper pinwheel until it coasts to rest. See docs/start.md#the-contract.
import type { AcceptsDecl, DrawTools, Msg, UpdateTools, Wake } from "@ianb/dapple";

export const size = { width: 450, height: 300 };
export const accepts = {
  time: "request",
  pointer: ["down"],
  keys: [" "], hint: "Space for wind",
  params: {
    strength: { type: "number", min: 4, max: 16, step: 1, default: 10 },
    gust: { type: "button", label: "Blow" },
  },
} as const satisfies AcceptsDecl;

interface Model { angle: number; speed: number; gusts: number }

export function init(): Model {
  return { angle: 0, speed: 0, gusts: 0 };
}

export function update(
  m: Model, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>,
): Model {
  switch (msg.type) {
    case "tick":
      return { ...m, angle: (m.angle + m.speed) % 360, speed: Math.max(0, m.speed - 0.25) };
    case "pointer":
    case "key":
    case "button":
      if (msg.type === "pointer" && msg.target !== "wheel") return m;
      if (msg.type === "key" && msg.phase === "up") return m;
      u.handled("blow");
      return { ...m, speed: u.params.strength, gusts: m.gusts + 1 };
  }
}

export function wake(m: Model): Wake {
  return m.speed > 0 ? "next" : "never";
}

export function summary(m: Model) {
  return { gusts: m.gusts };
}

const sail = [[0, 0], [-34, -66], [34, -90], [34, -30]] as const;
const colors = ["#e34c38", "#ef9820", "#12857e", "#32569b"];

export function draw(d: DrawTools<typeof accepts>, m: Model) {
  const paper = d.symbol({ key: "paper" }, () =>
    [0, 90, 180, 270].map((rotate, i) => d.group({ rotate }, [
      d.polygon(sail, { fill: colors[i] ?? "gold" }),
      d.polygon([[0, 0], [-34, -66], [34, -30]], { fill: "#fff", opacity: 0.35 }),
    ])),
  );
  return d.group({ translate: [225, 150] }, [
    d.rect(-225, -150, 450, 300, { fill: "#fff4da" }),
    m.speed > 0 && d.curve([[-206, -12], [-172, -32], [-130, -20], [-108, -26]], false, {
      stroke: "#418f9b", strokeWidth: 4 + m.speed, brush: "ink",
      gesture: { pressure: "press", wobble: 3, seed: 7 },
    }),
    d.rect(-5, 0, 10, 150, { fill: "#764733" }),
    d.group({ rotate: m.angle, name: "wheel" }, [
      d.use(paper, 0, 0),
      d.circle(0, 0, 10, { fill: "#382f42" }),
      d.circle(0, 0, 5, { fill: "#ffe389" }),
    ]),
    d.text(`Gusts: ${m.gusts}`, { x: 0, y: -138 }, {
      align: "center", fontSize: 18, fill: "#382f42",
    }),
  ]);
}
```

### How to read it

- 2–5 · Import types only from the root. Put helpers in `*-tea.ts`. [contract.md](contract.md)
- 6–13 · Declare inputs in `accepts`. A slider sets a value. Blow sends a message. [input-params.md](input-params.md)
- 15–26 · Keep state in the model. Replace it on change. [contract.md](contract.md)
- 27–33 · `Msg<typeof accepts>` narrows by type, then phase. [input-messages.md](input-messages.md#message-types)
- 30, 62 · Match the hit by name, even after rotation. [input-hits.md](input-hits.md)
- 37–39 · Request the next tick only while moving. [contract.md](contract.md#time-and-sequences)
- 32, 41 · `u.handled` sends the host a summary after the input. [embed-html.md](embed-html.md)
- 45–51 · `as const` keeps tuples. `??` handles missing entries. [draw-shapes.md](draw-shapes.md)
- 49–54, 63 · Record the sails once. Rotate the whole symbol. [draw-symbols.md](draw-symbols.md)
- 55–70 · Return every node. Later ones paint on top. Rotation is clockwise in degrees. [draw-layout.md](draw-layout.md)
- 57–60 · Pressure varies along the stroke. [brush-gestures.md](brush-gestures.md)
- 67–69 · Without a width, alignment anchors the text at x. [draw-text.md](draw-text.md)

## The loop

Use `npx dapple` or `pnpm dapple`, or `pnpm cli` in a checkout.
Save `[{"type":"mousedown","target":"wheel"},{"type":"advance","ticks":10},{"type":"rest"}]` as `figure/inputs.json`.
With `pointer: ["down"]`, omit `mouseup`.

```sh
dapple manifest figure
dapple run figure --inputs figure/inputs.json --out out
dapple page figure --out page.html
```

Refresh `dapple.json` after edits. Each run clears `out`.
Check `out/transcript.md` for warnings. For several snapshots, run `dapple sheet out`
and open `out/sheet.png` (single snapshots only for detail).
For a still, open its one image.
Replay after fixes. The page has live controls.
[Inputs and capture](../USING.md)

## A still in five lines

Refresh the manifest, then `dapple run figure --out out`.

```ts
import type { DrawTools } from "@ianb/dapple";

export function draw(d: DrawTools) {
  return d.circle(d.width / 2, d.height / 2, 40, { fill: "#e34c38" });
}
```

## What are you making?

- Still diagram → draw-shapes.md, draw-text.md and [callouts.md](callouts.md) for labels and leaders.
- Interactive figure → [input-messages.md](input-messages.md#message-types) (message table), input-hits.md and input-params.md.
- Figure inside your own HTML page → [embed-html.md](embed-html.md) for controls, size and an accessible name.
- Painted scene → brush-strokes.md, brush-gestures.md; first open [brush-samples.jpg](brush-samples.jpg).
- Sound → sound-voices.md and sound-samples.md.
- Map or large scene → regions.md and draw-symbols.md.

## Index

Topics sit beside start.md in docs/. For React and DappleFigure see [USING.md](../USING.md#react-figure-react).

- **contract** [exports, types, lint, time, `u.clock.date`, moments](contract.md)
- **input-messages** [messages, drag, hover, pan, zoom, `u.handled(name)`, `summary(model)`](input-messages.md)
- **input-params** [settings, buttons, `d.control`](input-params.md)
- **input-hits** [targets, `hitPad`, `--hits`](input-hits.md)
- **embed-html** [`mountFigure`, CSS, events, keys](embed-html.md)
- **html-layer** [`d.popup`, `d.buttons`, `html`, `#msg:` links](html-layer.md)
- **draw-basics** [nodes, angles, mistakes and `d.tween`](draw-basics.md)
- **draw-styles** [paint, `opacity`, `strokeDasharray`](draw-styles.md)
- **draw-shapes** [shapes, gradients, `d.path`](draw-shapes.md)
- **draw-text** [measure, wrap, fit, `sub` and `sup`](draw-text.md)
- **callouts** [leaders, `d.callouts`, `d.placeLabels`, `u.placeLabels`](callouts.md)
- **draw-layout** [rotate, scale, `d.clip`, masks, rows](draw-layout.md)
- **draw-symbols** [reuse, tint, `d.pixels`, cost](draw-symbols.md)
- **regions** [pan, zoom, `cullBox`, detail](regions.md)
- **draw-images** [import and fit `d.image(name)`](draw-images.md)
- **motion** [seconds, springs, `ease`, poses](motion.md)
- **animation-principles** [timing, loops, `dapple sheet`](animation-principles.md)
- **helpers** [`/random`, `/geometry`, `/color`, `/creature`](helpers.md)
- **references** [rigs from images, `dapple partmap`](references.md)
- **sound-voices** [`sound(model, p)`, notes, instruments](sound-voices.md)
- **sound-samples** [recordings and voice `id` and `at`](sound-samples.md)
- **perf** [debugging tools, slow runs, warnings, `--tiles`, `--scene`, `--detail`](perf.md)
- **brush-strokes** [`brush` presets, mixing and trails](brush-strokes.md)
- **brush-gestures** [`gesture: { pressure, wobble, seed }`, `d.paper`](brush-gestures.md)
- **svg** [`dapple svg`, `--moment`, `run --svg`, `renderers.checked`, `renderers.accepted`](svg.md)
- **effects** [blur, shadow, `blend` and `erase`](effects.md)
- **effect-shader** [WGSL `effects: { shader }`](effect-shader.md)
- **pixel-art** [pixel ramps and `dapple animate`](pixel-art.md)
- **print-styles** [worn ink, `effects: { shader }`](print-styles.md)
- **effect-glow** [`effects: { glow }`, `material: { emissive: 1 }`, `d.light`](effect-glow.md)
- **light** [`lighting`, materials and shadows](light.md)
