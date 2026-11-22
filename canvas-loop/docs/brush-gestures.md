# Gestures, paper and determinism
<!-- Produced from canvas-loop/facts/brush-gestures.yaml at threshold topic; edit the base, not this file. -->

`gesture: { pressure, wobble, seed }`, `v.paper`.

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
  pressure, width or colour keeps its wobble. Moving one of its points changes
  all of its randomness, unless you give it a `seed`.

`--seed` on the command line does not change brush marks.

Example: [`paint`](../src/examples/paint-tea.ts) — pointer strokes on the default taper, each with its own `seed`.

## Paper

Grainy brushes (pencil most of all) show the paper's tooth. The grain is fixed
to the coordinates where a mark is drawn, so a shape moved with `at` keeps its
texture. `v.paper({ scale, contrast, seed }, children)` sets the paper for
every brushed mark and paper effect in its children: `scale` is the size of
the tooth in pixels (default 3), `contrast` is 0..1 (default 0.7). Wrap the
whole drawing to change the paper everywhere; an inner `v.paper` wins inside
it. A picture uses its own `paper` option (default the default paper), not
the scope it is placed in; headless runs give a hint when the two differ for a brush or paper effect in
the picture.

`effects: { paper: amount }` on a group shows the paper's tooth in what the
group drew, only where it drew, so flat fills and gradients look printed on
paper. 0.3–0.6 is a typical range.

Example: [`paint-mixing`](../src/examples/paint-mixing-tea.ts) — one `v.paper` around the whole drawing.

## Determinism

The renderer is WebGPU: in a browser, and headless through Dawn. A render is
byte-identical every time within one runtime on one machine. A browser and a
headless run, or two machines, can differ slightly in antialiasing and in
the strength of marks built from many faint dabs; the look is the same.
