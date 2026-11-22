# Text
<!-- Produced from canvas-loop/facts/draw-text.yaml at threshold topic; edit the base, not this file. -->

This file covers `v.text`, `v.textBounds`, `u.textWidth`; `wrap`, `fit`, `halo`, `keepInside`; runs with `sub` and `sup`.

## Calls and options

```ts
v.text(s, { x, y, w?, h? }, options)       // a node
v.textBounds(s, { x, y, w?, h? }, options) // the bounds text draws, as data
v.textWidth(s, options)                    // width in logical pixels
u.textBounds(s, { x, y, w?, h? }, options) // in init and update: the same
u.textWidth(s, options)
```

| Option | Default |
| --- | --- |
| `size` | 12 |
| `font` (CSS family, e.g. `"Georgia, serif"`) | `"sans-serif"` |
| `style` (`"normal"`, `"italic"`, `"bold"`, `"bold italic"`) | `"normal"` |
| `fill` | `"#000000"` |
| `align` (`"left"`, `"center"`, `"right"`) | `"left"` |
| `valign` (`"top"`, `"middle"`, `"bottom"`, `"baseline"`) | `"top"` |
| `halo` (a color drawn as a band around the letters, under them) | none |
| `keepInside` (slide the text back inside the canvas, or a picture's box, 4px margin, when it would cross an edge) | off |
| `overlay` (the text floats over the drawing on purpose: the overlap check skips it) | off |
| `blend`, `erase` | as for a style |
| `wrap` | on when `w` is set |
| `fit` (shrink until the text fits the box) | off |
| `lineHeight` (multiple of `size`) | 1.25 |

- One line with no `w` draws at (x, y): `align` places it about `x` and
  `valign` about `y`. `"baseline"` puts the alphabetic baseline on `y`.
- With `w`, `x` is the box's left edge (not an anchor) and lines wrap at word
  breaks to the box width; `align` places each line inside the box. With `h`,
  `valign` places the lines inside the box.

## Measuring and overlap

- The bounds are `{ x, y, w, h, lines, size, overflow }`. `overflow` is true
  when the text does not fit the box.
- Use `textBounds` to place a label before drawing it, for example to size a
  backing box: measure, then return the box and the text in one list.
  `textBounds` measures where no transform moves the text; inside an `at`,
  the bounds are in the `at`'s coordinates.
- `u.textBounds` and `u.textWidth` measure in `init` and `update`, so a hit
  area or tile can be sized to its label instead of a guessed constant.
  Measure when you need it rather than storing widths in the model: a web
  font that loads later changes them. Headless runs and a browser can measure
  the same font slightly differently.
- Which fonts exist depends on the machine. Use common families, and end the list
  with a generic one (`"Georgia, serif"`); a list with no family the runtime
  has and no generic one gets a warning.
- Each character is drawn on its own: there are no ligatures, and scripts
  whose letters join or reorder (Arabic, Devanagari) are not shaped.
- The run warns, once per pair of texts, when two different texts overlap in
  a frame (the same text twice, as for a shadow, is not reported). A rotated
  text counts as the upright box around it. After ten pairs it stops
  reporting. A `halo` is part of the bounds; a `halo` in the background color
  keeps a label readable where it crosses a line. Text meant to float over
  other text (a tooltip, a hover hint by the pointer, a dragged label) takes
  `overlay: true`, and the check skips it; the text under it is still checked
  against the rest. Headless runs also warn when
  the font has no glyph for a character, which draws as an empty box or
  nothing; use a plain word or another character. Unicode subscript and
  superscript digits (`₂`, `⁻`) are missing in the headless fonts: write
  them as runs.

## Runs: subscripts and superscripts

Text content can be a list of runs instead of a string, for formulas,
units and exponents. A run is a string or `{ text, sub?, sup?, style? }`:

```ts
const sub = (text: string) => ({ text, sub: true });
v.text(["H", sub("2"), "O"], { x: 40, y: 80 }, { size: 28, valign: "baseline" }) // H₂O
v.text(["10", { text: "−3", sup: true }, " mol L", { text: "−1", sup: true }], { x: 40, y: 120 }, UNITS)
v.text(["k", { text: "obs", sub: true, style: "italic" }], { x: 40, y: 160 }, LABEL)
```

- `sub` and `sup` draw at 0.7 × `size`; `sub` moves the baseline down by
  0.22 × `size`, `sup` up by 0.38 × `size`. `style` sets that run's style.
- Runs are one line, measured and drawn as one text: one box (the line box
  at `size`, which layout and `keepInside` use; a large subscript's
  descender can reach a little below it), one baseline, one `fill`, one
  `name`.
  `textWidth` and `textBounds` (on `v` and `u`) take runs too.
- A `w` box aligns the line inside it and does not wrap; `fit` shrinks every
  run together.
- These throw at the call: `\n` in a run, `wrap: true`, a run with both `sub`
  and `sup`, and any other key (a run in another color is its own `v.text`).
