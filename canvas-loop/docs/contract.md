# The sketch contract
<!-- Produced from canvas-loop/facts/contract.yaml at threshold topic; edit the base, not this file. -->

Covers `u.record(keys, value)` for id-keyed state; `u.random()`, `u.randomChoice` in `update`; `u.today` (the date); one example per technique, `src/examples/<name>-tea.ts`.

## Running a sketch

```sh
pnpm --dir canvas-loop run cli run src/examples/orbit-tea.ts \
  --events src/examples/orbit-tea-events.json --out out
```

1. Write the sketch.
2. Render it from the repo root: `pnpm --dir canvas-loop run cli run <sketch.ts> --events <events.json> --out out [--seed 42] [--frames 120]`.
   `--dir` runs the command in `canvas-loop/`, so the paths are relative to it. Each run empties `--out` first.
   `run` first type-checks the sketch, its imports and its exports; a type error stops the run and is listed in the transcript.
3. `Read out/transcript.md`; its inline frame images render in `Read`.
4. Fix and re-run. A re-run reproduces the exact pixels.

## Contract details

A sketch without `params` writes `Util` (no type argument) and leaves out `p`.

`cli run` type-checks the sketch and the files it imports, and checks its
exports against this contract, before it runs: `update` and `draw` must take
the model `init` returns, and `draw` must return a drawing. A type error stops
the run and is listed in the transcript.

The lint preset caps functions at 2 parameters, except in `src/examples/`.
Elsewhere, put this exact comment on `update` and `draw`:
`// eslint-disable-next-line max-params -- TEA contract signature`.

Every param may also carry `label` (the words its control shows; default: the
param's name) and `hint` (a short line shown with it).

`Util` also has `record(keys, value)`: `u.record(IDS, () => 0)` builds a
`Record<Id, number>` for id-keyed state without casts. `DeepReadonly` keeps
tuples as tuples, so `Vec2` points can live in a `Model`.

`u.today` is today's date as `"YYYY-MM-DD"`, in `init` and `update`
(`Date` is disabled in a sketch); `draw` has no `u`, so keep the date in
the model. In a browser it is the viewer's local date when the figure
mounts, fixed for the figure's life: it does not change at midnight, and
a restart keeps it. A host may pin it with `mountSketch`'s `today`.
Headless, `cli run --date YYYY-MM-DD` sets it (default `2026-01-01`), so
a transcript does not change from day to day; the transcript header names
it. A browser recording's first line, `{ "type": "today", "date": "…" }`,
is the date it ran on: a replay uses it, and a `--date` that differs is an
error.

## Each frame

For each frame N, the runtime:

1. dispatches every scripted event for frame N, **in file order**, as msgs
   (a `param` event updates the runtime's param store *and* becomes a `param`
   msg; a `trigger` event becomes a `trigger` msg),
2. then dispatches `{ type: "tick", frame: N }`,
3. folding each through `update` in that order,
4. then calls `draw` **once** with the resulting model.

So the first event of frame N sees the state after frame **N−1**'s draw, and
each later event sees the folds before it. `draw` runs exactly once per frame headless. `init` runs once before frame 0.

Example: [`pendulum`](../src/examples/pendulum-tea.ts) — physics stepped in `update` at a fixed time step.

## Events file

The format is in the [README](../README.md#events-file). A mouse, wheel or pinch entry can aim
at a named drawing with `"target": "pan-left"` instead of `x` and `y`.

## The discipline

- **All state in `Model`.** No module-level `let`/`var`; `const` for fixed
  data/functions only.
- **State changes only by `update` returning a new `Model`.** Never mutate
  `model` (assignment, `delete`, `push`/`splice`/`sort`/…).
- **`draw` returns its drawing.** Every node it makes goes into the list it
  returns.
- **Modes as a discriminated-union field** on the model
  (`mode: { type: "idle" } | { type: "dragging"; index: number }`) + exhaustive
  switch — a statechart's modal part, zero machinery.
- **No async.** No `async`/`await`/`.then`/`new Promise`; runs are synchronous.
- **Exhaustive switch on `msg.type`.** Name every kind; no `default`. A kind the sketch ignores goes in grouped cases that return the model.
- **Import only `@ianbicking/canvas-loop`** (types only), its pure helper
  modules (`/motion`, `/random`, `/geometry`, `/color`, `/creature`, `/pixel`), and
  sibling `./<name>-tea.js` helpers.

Lint enforces most of it on `*-tea.ts` (`tea/no-module-state`,
`tea/no-model-mutation`, `tea/no-async-sketch`, `tea/no-classes`,
`no-restricted-imports`, and type-aware `switch-exhaustiveness-check`).
All are in the plugin's `configs.recommended`; the last needs a type-aware
typescript-eslint setup, and a sketch must be in a tsconfig project.

## Worked example

[`src/examples/orbit-tea.ts`](../src/examples/orbit-tea.ts) +
[`src/examples/orbit-tea-events.json`](../src/examples/orbit-tea-events.json): a sun with
three orbiting planets. It declares every param type but `text` (`speed-scale` number,
`show-orbits` boolean, `focus` select, `reset` trigger), keeps a mode union
(`{ type: "idle" } | { type: "selected"; name }`), and names each planet, so
a click on a *moving* planet selects it by name with no position math in
`update`; ArrowUp and ArrowDown change the selected planet's speed. The
events file aims its clicks with `"target": "planet-Venus"`.

`draw` returns one list: a `.map` over the planets, `&&` for what a param or
the mode turns on, and a small component per planet:

```ts
return [
  v.background("#0b1020"),
  p["show-orbits"] && model.planets.map((pl) => v.circle(SUN.x, SUN.y, pl.orbit, { stroke: "#26324f", weight: 1 })),
  v.circle(SUN.x, SUN.y, 20, { fill: "#fcd34d", effects: { glow: { blur: 18, color: "#f59e0b", strength: 2 } } }),
  model.planets.map((pl) => drawPlanet(v, { planet: pl, at: position(pl), selected: pl.name === selected })),
  v.column({ x: 12, y: 12, gap: 4 }, [ /* the readout */ ]),
];
```

```ts
case "pointer": {
  if (msg.phase !== "down") return model;
  const hit = model.planets.find((p) => msg.targets.includes(`planet-${p.name}`));
  if (hit !== undefined) {
    u.handled(`select ${hit.name}`);
    return { ...model, mode: { type: "selected", name: hit.name } };
  }
  …
}
```

Note the boundary: `reset` restores the *model* (planets, selection) but leaves
the *params* (`speed-scale`, `show-orbits`) at their current values — params are
the runtime's store, model is the sketch's.

## Types to import

- `@ianbicking/canvas-loop` (types only, `import type`) exports the
  contract types (`View`, `Util`, `Msg`, `DeepReadonly`, `ParamsDecl`,
  `ParamValues`, `RootDrawing`, `Drawing`), the drawing data types (`Vec2`,
  `PathCommand`, `ClipShape`, `ColorStop`, `Style`, `Paint`, `Effects`, `Material`,
  `Lighting`, `Picture`, `TextOptions`, `TextRun`, `Bounds`), sound
  (`Voice`, `NoteVoice`, `Instrument`, `SampleName`, `ScaleName`) and
  `EaseName`. Type a helper file's arguments with these rather than
  redeclaring them.
