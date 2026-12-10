# Drawing basics
<!-- Produced from dapple/facts/draw-basics.yaml at threshold topic; edit the base, not this file. -->

Covers `v.tween`, `v.ease`, `v.noise`, `v.toCanvas`, `v.cursor`, `v.debugBox`, `v.log`.

## Returning a drawing

```ts
import type { DeepReadonly, Drawing, RootDrawing, Style, View } from "@ianb/dapple";

const RING: Style = { stroke: "#f8fafc", weight: 2 };

function drawPlanet(v: View, planet: DeepReadonly<Planet>, selected: boolean): Drawing {
  return [
    v.circle(planet.x, planet.y, planet.r, { fill: planet.color }),
    selected && v.circle(planet.x, planet.y, planet.r + 4, RING),     // a condition is &&
  ];
}

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  return [
    v.background("#0b1020"),
    model.planets.map((planet, i) => drawPlanet(v, planet, model.selected === i)),  // a loop is .map
    v.at({ translate: [250, 200] }, [                                               // a scope takes its children
      v.circle(0, 0, 20, { fill: "#facc15" }),
      v.text("Sun", { x: 0, y: 30 }, { fill: "#e2e8f0", align: "center" }),
    ]),
  ];
}
```

- A loop that carries state (a running total, the previous point) can push
  into a local `const out: Drawing[] = []` and return it. Otherwise write
  `.map`, `&&` and components. For pieces placed one after another, use
  [`v.row` and `v.column`](draw-layout.md), not a cursor.
- A scope copies its children when it is called: changing the array later
  changes nothing.

- A node belongs to the frame that made it. Make the drawing again in each
  `draw`; to keep a drawing across frames, record it as a
  [picture](draw-pictures.md).

- `log`, `warn`, `snapshot`, `cursor` and `control` are not drawings: call them as
  statements before `return`.

## Mistakes and what you see

| Mistake | What you see |
| --- | --- |
| `draw` has no `return` | `cli run` stops on a type error: `TS2355: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value`, or without a return type, `the export "draw" does not fit the sketch contract … Type 'void' is not assignable to type 'RootDrawing'`. With `--no-typecheck`: `RemovedCallError: … drawing calls as statements was removed: return the drawing from draw`. |
| A node made and not returned (`v.circle(…);` as a statement, a helper's result dropped) | The frame draws without it, and the transcript warns with its line: `warn: v.circle made a drawing that was not returned; put it in the list draw returns, or in a scope's children (at sketch-tea.ts:10:5)`. |
| A node kept and returned in a later frame | The frame fails: `group: this drawing was made in an earlier frame; make it again in draw, or record it once as a picture (at …)`. |
| A number where a child goes (`count && v.rect(…)` with `count` 0) | A type error: `Type 'number' is not assignable to type 'Drawing'`. With `--no-typecheck`: `a child must be a drawing …; got the number 0`. Write `count > 0 && …`. |
| A body function (`v.group(options, () => { … })`, the old form) | A type error. With `--no-typecheck`: `RemovedCallError: group(options, body function) was removed: group takes its children as a list`. |

## Other View members

- `v.width`, `v.height`: the canvas size, or the picture's size inside a
  picture body.
- `v.tween(keys, t, ease?)`: a number moving through keyframes
  `[[time, value], …]` (sorted by time) at time `t`, eased within each span:
  `v.tween([[0, 40], [30, 260], [60, 260]], model.frame, "in-out")`. It holds
  the first and last values outside the keys. `v.tweenPoint` does the same
  for tuples (points, color channels). Eases: `"linear"` (default), `"in"`,
  `"out"`, `"in-out"`, `"out-back"` (overshoots and settles), `"step"`
  (holds, then jumps at the span's end). A keyframe `[time, value, ease]`
  eases the span it starts with its own curve. Two keyframes at the same time
  make a jump. `v.ease(name, u)` is one curve at `u` in 0..1.
- `v.noise(x, y?, z?)`: smooth value noise, 0..1, of its coordinates, as p5's
  `noise`. The run's seed sets it. Use it for flicker and texture in `draw`,
  which has no `random`.
- `v.toCanvas(point, scopes)`: `point` in canvas coordinates, when it sits
  inside the `at` scopes listed outermost first:
  `v.toCanvas([0, -40], [{ translate: [200, 150] }, { rotate: angle }])`.
- `v.light(light)`: a light node for a lit group (see
  [light.md](light.md)).
- `v.debugBox(label, x, y, w, h)`: a labelled box drawn only with
  `run --outline`. It is a node: return it.
- `v.control(name, box)`: see [Inputs over the canvas](input-params.md).
- `v.cursor(kind)`: the pointer's look over a browser figure. It starts as
  the normal arrow. Set `pointer` over something a tap acts on, `grab` over
  something draggable, and back to `default` elsewhere. Headless, it does
  nothing.
- `v.log(...args)`: a frame-tagged transcript line. It forces that frame's
  image into the transcript; log what you read, not every frame.
- `v.warn(key, message)`: a warning for a condition the drawing found. Call it
  on every frame the condition holds: the run prints one `warn:` line per `key`
  and call line, with the sketch's `file:line`, and counts it in the closing
  summary with the frames it fired on (`prob-sum: frames 12–40, 29 frames`). It
  forces no frame capture, and `cli examples check` fails on it. In a browser
  it is one `console.warn`. `u.warn(key, message)` does the same in `update`.
  `console` is not typed in a sketch: use `v.log`/`u.warn`/`v.warn`.
- `v.snapshot(label?)`: capture this frame.

`v.ctx`, `v.cache`, `v.sprite`, `v.image` and `v.paperTexture` are gone; a
call throws `RemovedCallError` naming what replaces it. Use pictures for
`cache`, `sprite` and `image`, `effects: { paper }` for `paperTexture`, and the
`View`'s calls, `at({ matrix })` or `v.pixels` for `ctx`.

Example: [`lamps`](../src/examples/lamps-tea.ts) — animation as tweens of the frames since a recorded click.
