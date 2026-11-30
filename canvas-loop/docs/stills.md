# Stills: a still backdrop as an image
<!-- Produced from canvas-loop/facts/stills.yaml at threshold topic; edit the base, not this file. -->

Covers the `stills` export, `v.still`, `under: true`.

A **still** is a part of the scene that depends on nothing: a backdrop
that never moves. The sketch declares it with a size and a `draw`
function. A host can draw it once into an image and show the image
beneath the canvas.

- A still is a cache of your drawing code. The code is the source. The
  image can be deleted at any time; the still then draws from its code.
- Measure first. A still trades a build step and some sharpness for
  frame time while a person pans and zooms.
- A still shows as an image only once the host has built it, and again
  after each edit. In a Bee Box figure, run `bbx figure stills <card>`
  after the edit, then `bbx figure stills <card> --check`. `bbx figure
  run` always draws stills live, so it cannot show the gain.
- Loading is not state. A sketch cannot tell whether the image has
  arrived or exists, and its frames are the same either way.
- Keep on the canvas: anything that moves, anything that reads the model
  or params, hit shapes, and text.

## When a still pays

- A still pays for a backdrop larger than the view that a person drags or
  zooms, when the backdrop holds a brush, an effect, a mask, lighting or
  a blend. Such a picture is drawn in tiles, and every visible tile is
  drawn again at each zoom step ([perf.md](perf.md)). An illustrated
  map's ground is the case.
- A still does not pay for a few hundred shapes, or for a backdrop of
  flat fills and strokes. A `v.picture` with no `deps` keeps those
  between frames ([draw-pictures.md](draw-pictures.md)), and a flat
  picture pans and zooms without being drawn again.
- A part that changes with the model or params is not a still. It stays
  a picture with `deps`.

## The recipe

Declare each still in the `stills` export, and return one fixed frame
shape from `draw`:

```ts
import type { DeepReadonly, RootDrawing, StillView, StillsDecl, View } from "@ianbicking/canvas-loop";

export const stills = {
  meadow: { width: 960, height: 640, draw: (v: StillView) => meadow(v) },
} satisfies StillsDecl;

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  const camera = { translate: [-model.x, -model.y] } as const;
  return [
    v.background("#a7c98b"),                                            // 1. a plain color
    v.at(camera, v.place(v.still("meadow"), 0, 0, { under: true })),    // 2. the still, alone in its v.at
    v.group({}, v.at(camera, [boat(v, boatX(model.t)), bridge(v)])),    // 3. one plain group: everything else
  ];
}
```

- A declaration is `{ width, height, scale?, draw }`. `width` and
  `height` are in still units, and the drawing is clipped to
  0..`width` × 0..`height`. `scale` (default 2) is image texels per
  unit; each side × `scale` is at most 16384. A name is lowercase
  letters, digits and dashes, starting with a letter. The declaration is
  checked when the sketch loads; another field, or a size that is not a
  finite number above 0, is refused.
- `v.still(name)` returns a sized `Picture` with no deps, recorded the
  first time it is placed and kept for the run. Call it in each `draw`.
  An undeclared name is an error that lists the declared names.
- Keys that start `still:` belong to `v.still`. A `v.picture` or
  `v.pixels` with such a key is refused:
  `picture key "still:meadow": keys starting "still:" belong to v.still; give the picture another key`.

- A Bee Box figure keeps its default-exported mount factory beneath
  these exports. The example has none: do not drop yours when you copy
  from it.

Example: [`backdrop`](../src/examples/backdrop-tea.ts) — a meadow still under a boat and a bridge, panned by a drag.

## The frame shape

- `v.place(v.still(name), x, y, { under: true })` puts the still beneath
  everything the canvas draws, so a host can show it as an image. The
  frame then has exactly this shape, or the call is refused:
  `[v.background(color)?, v.at(…, v.place(v.still(name), x, y, { under: true })), v.group({}, [everything else])]`.
  The `v.at` scopes around the placement only translate and scale the
  same on both axes; neither they nor the placement have a `name`, and
  the placement has no `opacity`, `blend`, `erase`, `tint` or
  `material`. `v.popup` and `v.buttons` go at the root of the frame or
  in the group, not in the `v.at` around the placement. Everything else
  goes in the one group, so a blend, erase or smudge there never reads
  the still. Another placement of the same still (a minimap) draws as a
  picture does. Every headless run draws stills live.
- **Why one group.** The image is not on the canvas, so nothing on the
  canvas can read it. A `v.group` is one layer of its own: a `blend`, an
  `erase` or a smudge inside it reads only that layer. With everything
  else in the group, the browser with the image, the browser without it
  and a headless run show the same picture, within the error of the
  image's WebP encoding at quality 90.
- The under placement may take a `multiply` (night, dusk): the host shows
  that color multiplied over the image, as the canvas multiplies the
  still's colors. Give the canvas's pictures the same `multiply` in the
  group. A shade drawn in the group (a `blend: "multiply"` rect) does not
  darken the still. A look that must read the backdrop drops `under`: the
  still then draws on the canvas as a picture, and no host shows it as an
  image.
- The leading `v.background` is a plain color, not a gradient. It shows
  wherever the still does not cover the view, and under the foreground
  until the image arrives.
- A frame has one under placement, and only a still can be placed
  under. Frames may place different stills.
- The under placement is returned from `draw` itself. One made in `draw`
  and returned from a `v.picture` body is refused:
  `picture "mini" holds the under placement of still "meadow": the under placement is returned from draw itself, not from a picture body`.
- A frame in another shape is one error. It says what it found, prints
  the shape, and ends: ``or drop `under` to draw the still on the canvas``.
  For a drawing put beside the placement in its `v.at`:

```
Sketch API misuse: v.place(…, { under: true }): the v.at around the placement holds 2 drawings; it holds the placement alone, and the rest goes in the group.
A frame with an under placement returns, in order (v.popup and v.buttons go at the top level or in the group):
  1. v.background(color) (optional; a plain color)
  2. v.at({ translate, scale }, v.place(v.still(name), x, y, { under: true })) (the v.at is optional)
  3. v.group({}, [everything else])
or drop `under` to draw the still on the canvas
```

## What goes in the still

- **In the still:** everything that never moves and that nothing moving
  passes behind. On a map: the ground, water and roads.
- **On the canvas, in the group:** anything that moves, and a fixed thing
  that a moving thing passes behind. The under plane is beneath
  everything, so nothing passes behind a part of it. A fixed part on the
  canvas goes in a `v.picture` with no `deps`.
- **Buildings and trees: a choice.** On the canvas, cars pass behind
  them. In the still, cars draw over them, and the figure uses much less
  memory: on one illustrated map, page and GPU memory fell about 300 MB at
  `scale` 4 with them in the still, and did not fall with only the ground
  there. Hit shapes for them stay on the canvas. A look that fades or
  masks them (a highlight) drops `under` while it shows, so the still
  draws live for that time.
- A still may place the sketch's image files with `v.image`: a build
  decodes them as a run does.
- Paint every pixel of the still's rectangle: start its drawing with a
  rect of the whole size. A host builds no image for a still that leaves
  a pixel transparent.
- A look that is drawn differently (a season) is another still. One
  function can make both declarations:

```ts
const ground = (season: Season) => ({ width: 960, height: 640, draw: (v: StillView) => drawGround(v, season) });
export const stills = { "ground-summer": ground("summer"), "ground-winter": ground("winter") } satisfies StillsDecl;
// in draw: v.still(`ground-${model.season}`)
```

## What a still's draw may read

- A still's `draw` gets a `StillView`: no model, no params and no `u`. It
  may not call `v.text`, `v.textWidth`, `v.textBounds`, `v.control`,
  `v.popup`, `v.buttons`, `v.log`, `v.snapshot`, `v.cursor` or
  `v.still`, nor give a drawing a `name`;
  `v.noise` uses seed 0, and `v.width` and `v.height` are the still's
  size. Read only what the declaration closes over and never reassigns:
  a palette variable set from params at mount gives the still the value
  it had when the still was first drawn.
- Text is refused because a built image is drawn with other fonts than
  the viewer's. A name is refused because an image takes no pointer.
  Draw labels and hit shapes on the canvas.
- Text measuring is refused for the same reason: a build measures with
  other fonts. Layout that follows text (a sign board sized to its
  label) stays on the canvas.
- The runtime refuses text, names and those calls. It cannot see a read
  of outside state, and raises no error for this:

```ts
let palette = DAY;                      // the page sets it to NIGHT before it mounts the sketch
export const stills = {
  ground: { width: 960, height: 640, draw: (v: StillView) => drawGround(v, palette) },   // wrong
} satisfies StillsDecl;
```

- A build loads the module and calls only the still's `draw`, so its
  image holds `DAY`. The page that set `NIGHT` shows the day image under
  a night foreground, and draws a night ground when no image exists.
  Make each look its own still that closes over a constant, as the
  seasons above.
- An image holds `scale` texels per still unit. Shown larger than that
  (zoomed in), it is soft, not blank. Raise `scale`, or keep detail that
  must stay sharp on the canvas. Live drawing is sharp at every zoom, so
  a headless capture does not show the softness.

## Building and checking

canvas-loop draws a still live unless its host passes an image:
`cli run`, `examples check` and the playground call the still's `draw`,
and the CLI has no build command. The host builds the images. In a Bee Box
figure:

- The named `stills` export is enough: the factory's module literal
  need not list it.
- `bbx figure run` always draws stills live. It shows an edit with no
  build, and its captures are the reference for the picture.
- `bbx figure stills <card>` type-checks and compiles the entry as
  `bbx figure run` does, draws every declared still at its `scale`, and
  writes each still as WebP tiles into `_tmp/figure-stills/<fingerprint>/`.
  It prints one line per still and a summary:

```
✓ <card>
    meadow: 1920×1280 texels in 3 levels, 17 tiles, <n> bytes, <t> ms
    published _tmp/figure-stills/<fingerprint>/ in <s> s, build peak RSS <g> GB
```

- A still with a transparent pixel gets no image and draws live. Its
  line reads ``<name>: live only, <w>×<h> texels, <t> ms: <p>% of pixels are transparent (<a> of <b>); paint every pixel (a background rect) to build an image``.
- Run again with no edit, it builds nothing and prints
  `already built: _tmp/figure-stills/<fingerprint>/`.
- `--timeout <ms>` stops a build after that long (default 300000).
- `bbx figure stills <card> --check` builds nothing. It prints
  `fingerprint <fingerprint>` and one line per declared still:
  `<name>: built, <w>×<h> texels in <n> levels, <t> tiles (<dir>/)`,
  `<name>: live only: <why>` or `<name>: not built`. A built still with a
  tile file gone reads `<name>: missing <file>; remove <set>/ and build again`. It exits
  non-zero when the set is not built or a tile file is missing.
- The fingerprint is a hash of the exact bytes of the entry and of every
  code, data and image file it imports. An edit to any of them gives a
  new fingerprint, and the old images are not used: the figure draws
  live, and the browser console says
  `figure <card>: stills not built for this code: run bbx figure stills <card>`. Build
  again after each edit. The sketch never writes a fingerprint, a hash
  or an image path.
- An open figure does not notice a new build or a swept cache: reload
  the page. Reload it too after an edit to a file the sketch imports. A
  page that has not reloaded keeps its old module with the images that
  match it.
- `_tmp/figure-stills/` is a cache. It is not committed. Housekeeping
  removes a set a week after its build or its last use by a page. The
  figure then draws live until the next build, and `--check` says
  `not built`.
- Do not stitch images in a script of your own, and do not put rendered
  pictures of the scene in `images`. The `draw` function is the source.

## Measuring

1. Before the change, run the figure with an events file that pans and
   zooms: `bbx figure run <card> --events <file> --out _tmp/cmp/<topic>-before`.
   Read its warnings, and the summary line: frames, seconds elapsed and
   `render child peak RSS`. They cover the whole headless run (only
   captured frames are rendered), not the backdrop alone.
2. Move the backdrop into a still and return the frame shape. Run again
   with the same events file and `--out _tmp/cmp/<topic>-after`. Compare
   the labeled snapshots of the two runs. The picture is the same,
   except where a blend or erase read the backdrop before.
3. Run `bbx figure stills <card>` and read each still's texels and bytes
   and the build's peak. The page decodes only the tiles in view, at the
   level nearest the zoom, over one small coarse level: its memory follows
   the view, not the still's size.
4. Run `bbx figure stills <card> --check` and see `<name>: built` for
   each still.
5. `bbx figure run` draws live, so its time and memory do not change
   after a build. The gain is in the browser. Reload the card, see that
   the console does not say
   `figure <card>: stills not built for this code: run bbx figure stills <card>`,
   and make the same pan as before the build.
