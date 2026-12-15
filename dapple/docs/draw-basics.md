[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Drawing basics
<!-- Produced from dapple/facts/draw-basics.yaml at threshold topic; edit the base, not this file. -->

Covers `d.tween`, `d.ease`, `d.noise`, `d.toCanvas`, `d.cursor`, `d.debugBox`, `d.log`.

## Returning a drawing

Each drawing call on `d` returns a node and draws nothing by itself. `draw`
returns the drawing, and the renderer draws it on a clear canvas.
Later items draw over earlier ones. Nothing on `DrawTools` sets state that a later
call reads: each call says how it paints. Drawing names follow SVG. Angles are in
degrees, clockwise from +x on screen. JavaScript’s `Math` uses radians.
Convert an `atan2` result with `Math.atan2(dy, dx) * 180 / Math.PI`.

- A **`Drawing`** is a node, a list of drawings (nested lists are flattened),
  or `null`, `undefined` or `false` for nothing. A component is a function
  that returns one. `draw` returns a **`RootDrawing`**: the same without
  `undefined`. An empty drawing returns `null` or `[]`.

```ts
import type { DeepReadonly, Drawing, RootDrawing, Style, DrawTools } from "@ianb/dapple";

const RING: Style = { stroke: "#f8fafc", strokeWidth: 2 };

function drawPlanet(d: DrawTools, planet: DeepReadonly<Planet>, selected: boolean): Drawing {
  return [
    d.circle(planet.x, planet.y, planet.r, { fill: planet.color }),
    selected && d.circle(planet.x, planet.y, planet.r + 4, RING),     // a condition is &&
  ];
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  return [
    d.background("#0b1020"),
    model.planets.map((planet, i) => drawPlanet(d, planet, model.selected === i)),  // a loop is .map
    d.group({ translate: [250, 200] }, [                                            // a group takes its children
      d.circle(0, 0, 20, { fill: "#facc15" }),
      d.text("Sun", { x: 0, y: 30 }, { fill: "#e2e8f0", align: "center" }),
    ]),
  ];
}
```

- A loop that carries state (a running total, the previous point) can push
  into a local `const out: Drawing[] = []` and return it. Otherwise write
  `.map`, `&&` and components. For pieces placed one after another, use
  [`d.row` and `d.column`](draw-layout.md), not a cursor.
- A container copies its children when it is called: changing the array later
  changes nothing.

- A node belongs to the call that made it. Make the drawing again in each
  `draw`; to keep a drawing across draws, record it as a
  [symbol](draw-symbols.md).

- `log`, `warn`, `snapshot`, `cursor` and `control` are not drawings: call them as
  statements before `return`.

## Mistakes and what you see

| Mistake | What you see |
| --- | --- |
| `draw` has no `return` | `dapple run` stops on a type error: `TS2355: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value`, or without a return type, `the export "draw" does not fit the figure contract … Type 'void' is not assignable to type 'RootDrawing'`. With `--no-typecheck`: `RemovedCallError: … drawing calls as statements was removed: return the drawing from draw`. |
| A node made and not returned (`d.circle(…);` as a statement, a helper's result dropped) | The image omits it. The transcript reports up to eight new unreturned drawings per draw by source line, for example `warn: d.circle made a drawing that was not returned; put it in the list draw returns, or in a container's children (docs/draw-basics.md#mistakes-and-what-you-see) (at figure.ts:10:5)`. |
| A node kept and returned in a later draw | The draw fails: `group: this drawing was made in an earlier draw; make it again in draw, or record it once as a symbol (at …)`. |
| A number where a child goes (`count && d.rect(…)` with `count` 0) | A type error: `Type 'number' is not assignable to type 'Drawing'`. With `--no-typecheck`: `a child must be a drawing …; got the number 0`. Write `count > 0 && …`. |
| A body function (`d.group({ ...options, isolate: true }, () => { … })`, the old form) | A type error. With `--no-typecheck`: `RemovedCallError: group(options, body function) was removed: group takes its children as a list`. |

## Other DrawTools members

- `d.width`, `d.height` give the logical size of the figure. Inside an
  explicitly sized symbol's body they give the symbol's size. Reading
  either inside a self-sizing symbol is an error.
- `d.tween(keys, t, ease?)`: a number moving through keyframes
  `[[time, value], …]` (sorted by time) at time `t`, eased within each span:
  `d.tween([[0, 40], [30, 260], [60, 260]], model.tick, "in-out")`. It holds
  the first and last values outside the keys. `d.tweenPoint` does the same
  for tuples (points, color channels). Eases: `"linear"` (default), `"in"`,
  `"out"`, `"in-out"`, `"out-back"` (overshoots and settles), `"step"`
  (holds, then jumps at the span's end). A keyframe `[time, value, ease]`
  eases the span it starts with its own curve. Two keyframes at the same time
  make a jump. `d.ease(name, u)` is one curve at `u` in 0..1.
- With `seed: true`, `d.noise(x, y?, z?)` gives smooth value noise, 0..1, of its coordinates, as p5's
  `noise`. The run's seed sets it. Use it for flicker and texture in `draw`,
  which has no `random`.
- `d.toCanvas(point, containers)` returns `point` in canvas coordinates.
  List the group options outermost first. Only transforms move the point.
  For example, rotate the point before translating it with
  `d.toCanvas([0, -40], [{ translate: [200, 150] }, { rotate: angle }])`.
- `d.light(light)`: a light node for a lit group (see
  [light.md](light.md)).
- `d.debugBox(label, x, y, w, h)`: a labelled box drawn only with
  `run --outline`. It is a node: return it.
- `d.control(name, box)`: see [Inputs over the canvas](input-params.md).
- `d.cursor(kind)`: the pointer's look over a browser figure. It starts as
  the normal arrow. Set `pointer` over something a tap acts on, `grab` over
  something draggable, and back to `default` elsewhere. Headless, it does
  nothing.
- `d.log(...args)`: a tick-tagged transcript line. It forces that tick's
  image into the transcript; log what you read, not every tick.
- `d.warn(key, message)`: a warning for a condition the drawing found. Call it
  on every tick the condition holds: the run prints one `warn:` line per `key`
  and call line, with the figure's `file:line`, and counts it in the closing
  summary with the ticks it fired on (`prob-sum: ticks 12–40, 29 ticks`). It
  forces no snapshot, and the checkout’s `dapple examples check` fails on it. In a browser
  it is one `console.warn`. `u.warn(key, message)` does the same in `update`.
  `console` is not typed in a figure: use `d.log`/`u.warn`/`d.warn`.
- `d.snapshot(label?)`: capture this image.

`d.image(name)` returns a symbol for a declared image. Draw it with
`d.use`. The removed calls `d.ctx`, `d.cache`, `d.sprite` and `d.paperTexture`
throw `RemovedCallError`. Use `DrawTools` calls or `d.pixels` for `ctx`, symbols
for `cache` and `sprite`, and `effects: { paper }` for `paperTexture`.

Example: [`lamps`](../src/examples/lamps/figure.ts) — animation as tweens of the ticks since a recorded click.
