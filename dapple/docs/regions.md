[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Regions
<!-- Produced from dapple/facts/regions.yaml at threshold topic; edit the base, not this file. -->

`@ianb/dapple/regions` exports `regions`, types `Region` and `Detail`.

## The camera

Build a region set once in back-to-front order. Each `cullBox` is a world
rectangle `{ x, y, w, h }`. The cull box must contain everything the region
paints. It controls when dapple can skip drawing. It does not clip, and it
is not a click target. Batched neighbors can be drawn together.

Give the set a unique `key`, each region a key within the set and each
detail a key within its region. Use stable, non-empty strings. Reuse the same declaration
across draws. A second declaration with that key in one recorder is
an error. Symbol and pixel keys starting with “regions:” or “detail:”
belong to the helper.

```ts
import { regions } from "@ianb/dapple/regions";

const dial = regions({ key: "watch" }, [{
  key: "face", cullBox: { x: -10, y: -10, w: 20, h: 20 },
  draw: d => d.circle(0, 0, 10, { fill: "#173345" }),
  details: [{
    key: "ticks", minWidthPx: 80, fadeOverPx: 20,
    draw: d => Array.from({ length: 12 }, (_, i) =>
      d.group({ rotate: i * 30 }, d.line(0, -9, 0, -7, { stroke: "white" }))),
  }],
}]);

// In draw, with zoom from the model or a param, centered on (0, 0)
const w = d.width / zoom, h = d.height / zoom;
const view = { x: -w / 2, y: -h / 2, w, h };
return d.group({ translate: [d.width / 2, d.height / 2], scale: zoom },
  dial(d, { view, scale: zoom }));
```

Supply the visible world rectangle as `view` and the number of logical
canvas pixels per world unit as `scale`. The figure owns the camera
transform. For a pan, move the view by the same world distance as the
camera. A cull box touching the view counts.

## Detail by width

The region's `referenceWidth` is the length in world units used to decide
when details appear. It defaults to `cullBox.w`. For a house with a patio,
use the width of the house if that should determine when windows appear.
The on-screen width is `referenceWidth * scale` logical pixels.
At `minWidthPx` a detail joins the drawing. With
`fadeOverPx`, it starts invisible and reaches full opacity that many pixels
later. A detail can have its own smaller `cullBox` inside the region. Its
body runs only when needed to record or check a visible addition.
Put expensive work inside `draw`. See the
[ladybird](../src/examples/regions/figure.ts) and its
[three zooms](../src/examples/regions/inputs.json).

The base draws first, then its visible `details` in list order, then
the next region. A nearer branch can cover both the bird and its spots.
Give overlapping additions the order they need even if one starts at
a smaller size.

## Keeping symbols

The helper asks for self-sizing symbols with `d.symbol` and places
each at the world origin with `d.use`. Pass `d.use` options in
`{ view, scale, use: { multiply: nightColor } }`. A fade multiplies
the opacity of each use. Camera changes reuse recorded art. Pass changing
inputs after the camera, as in `trees(d, camera, season)` for a region set
declared with `regions<[Season]>`. Each `draw(d, season)` receives
those inputs and they go in symbol `deps`. Use plain data. Keep time
and moving objects outside the region set.

For many small regions, `regions({ key, maxSpan }, items)` lets
neighbors share a symbol up to `maxSpan` world units across and tall.
The whole group records if its box reaches the view. A region with
details always stands alone. Group only ordinary opaque uses
where disjoint regions can trade order safely. Leave grouping off for
padded hits, blending, erase or per-region opacity. Testing mode warns
about these uses on shared symbols. For example, two opaque
squares placed separately at half opacity reach 75% opacity where they
overlap. Placed together they reach only 50%. A single large symbol
can still cost time on the GPU at each new zoom.

## Checks

Use finite coordinates and positive finite sizes, scales and thresholds.
Invalid declarations fail even before a visit. In testing mode the
recorder warns when ink may escape a cull box, including an individual
region inside a group. Its estimate includes strokes and effects and
can extend past a clip. Visit each detail to check it. A bad cull box can
hide a region before the recorder gets to see it.
