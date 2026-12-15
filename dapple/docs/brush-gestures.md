[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Gestures, paper and determinism
<!-- Produced from dapple/facts/brush-gestures.yaml at threshold topic; edit the base, not this file. -->

`gesture: { pressure, wobble, seed }`, `d.paper`.

## Gestures

A style's `gesture: { pressure, wobble, seed }` sets how the hand moves for
its brushed marks. Without a brush it does nothing.

- `pressure` is a value over the mark's length, from its start (0) to its
  end (1):
  - a number, e.g. `0.6`
  - a preset: `"even"`, `"taper"` (thin at both ends), `"taper-in"`,
    `"taper-out"`, `"swell"` (thick in the middle), `"press"` (heavy start,
    lighter end)
  - keyframes `[[0, 0.2], [0.3, 1], [1, 0.4]]`, sorted by position

  The default is `"taper"` for open shapes and `"even"` for closed ones.
- `wobble` moves the line sideways by up to that many pixels, smoothly, like a
  hand. The default is 0.
- `faint: true` says the mark is meant to be faint, so it gets no faint-mark
  warning (see "Faint marks" in [perf.md](perf.md)).
- `seed` fixes a mark's random character (wobble, scatter, bristle drying).
  Without a seed, a mark's randomness comes from its own points only. Adding
  or removing **another** mark never changes this one, and changing its brush,
  pressure, width or color keeps its wobble. Moving one of its points changes
  all of its randomness, unless you give it a `seed`.

`--seed` on the command line does not change brush marks.

Example: [`paint`](../src/examples/paint/figure.ts) — pointer strokes on the default taper, each with its own `seed`.

## Paper

`grain` controls how the paper affects a brush.

- On `pencil` it varies the graphite tone. On `chalk` it controls how much
  paper shows in the gaps. At 1 the valleys can stay completely bare.
  Both sample the paper at fixed positions on the canvas or in the symbol.
- On `marker`, `wash` and dry `bristle`, a `grain` override has no effect.
- On `ink`, `airbrush`, paint bodies and custom brushes, grain reduces
  coverage in the valleys. On `smudge` and `wet` it does this per dab.
  This texture moves with a shape translated by `d.group`.
- Changing a stamp's `tip` or adding `hueJitter` or `lightJitter` uses
  round dabs. In that case `pencil` and `chalk` use the same paper mask
  as custom stamps.

`d.paper({ scale, contrast, seed }, children)` sets the paper for brushes
and paper effects in its children. `scale` is the size of the tooth in
pixels (default 3), `contrast` is 0..1 (default 0.7). Wrap the whole
drawing to change the paper everywhere. An inner `d.paper` wins inside
it. A symbol uses its own `paper` option (default the default paper).
Headless runs give a hint when a brush or paper effect in the symbol
uses different paper from the container it is placed in.

`effects: { paper: amount }` on a group shows the paper's tooth in what the
group drew, only where it drew, so flat fills and gradients look printed on
paper. 0.3–0.6 is a typical range.

Example: [`paint-mixing`](../src/examples/paint-mixing/figure.ts) — one `d.paper` around the whole drawing.

## Determinism

The renderer is WebGPU: in a browser, and headless through Dawn. A render is
byte-identical every time within one runtime on one machine. A browser and a
headless run, or two machines, can differ slightly in antialiasing and in
the strength of marks built from many faint dabs; the look is the same.
