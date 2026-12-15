# Drawing a place at many scales

## Before merging

Pushing to `main` publishes the gallery. **The biggest gain is the return
from the mural to the whole map.** The longest frame using the graphics
processor (GPU) fell from 1,417 to 33 milliseconds. The first whole-map
view paused for about 400 milliseconds in round 4. [Round 9](#round-9-the-whole-map)
reduces the work at fit in both renderers. The headed GPU check in
`4dc690b` recorded 21 to 40 frames/s on first fit, 37 to 60 at rest
and 34 to 53 on return from the mural. All 34 journey frames matched.

**For sketch authors.** With the optional `regions` helper, give each
subject a rectangle and add details as it grows on screen. The helper
selects visible subjects and keeps their paint order. Existing sketches
need no edits. The GPU skips distant
parts of large pictures and uses smaller temporary surfaces for small
ones. Live SVG (scalable vector graphics in the browser) drops definitions
after 600 frames without use.

**For Powderhorn.** Whole buildings and trees replace square tiles.
Maximum zoom rises from 5.66× to 45.25×. Names fade away by 11.31×.
Windows gain curtains and plants, and the murals and shared patio on
East 35th Street come into focus. A late scroll no longer cancels a drag.

Frames shown per second in Chrome, rounded median of three runs.
Higher is smoother. Compare [main's tiles](2026-12-12-svg-plan.md#stage-4-layers)
with round 8 for the standard script and round 4 for the mural trip.
The trip requests 45×, beyond main's normal limit of 5.66×.

| Action | GPU, main | GPU, regions | SVG, main | SVG, regions |
|---|---:|---:|---:|---:|
| Watch traffic | 26 | 43 | 60 | 60 |
| Scroll to pan | 23 | 41 | 19 | 31 |
| Drag to pan | 28 | 44 | 32 | 30 |
| Change season | 8 | 35 | 40 | 51 |
| Zoom to mural | 48 | 50 | 59 | 59 |
| Return to whole map | 0 | 34 | 26 | 47 |

**Risks and coverage.** SVG drag varied from 29 to 45, so the difference
is inconclusive. The GPU may use up to 29.5 MB more temporary storage
and round 9 can keep up to 16 MiB of small picture rasters.
Skipping the wrong shapes could leave gaps in any sketch. Round 2 GPU
tests checked edges, overlaps, text and moving crops pixel by pixel.
The examples passed, with separate day, night and mural renders of the map.
After the memory fix, 344 captures of the other 19 gallery pieces and 20
shared examples matched main in saved and live SVG in Node (JavaScript
outside the browser). SVG omits some effects and brushwork. On the real
GPU, all frames of the other 19 gallery pieces matched main in round 6
except one pixel in `silhouette-theatre`, different by 20/255.

Round 7 crops oversized tinted images to the visible area. On the GPU
the close and market frames matched round 6 byte for byte. Worst winter
pan input to present fell from 83 to 34 ms in Chrome. Both winter still
views showed 60 frames/s. In [round 8](#round-8-changing-seasons), median
GPU input to present at the maple fell from 257 to 30 ms. At street
scale the worst season switch fell from 537 to 289 ms. All 39 close and
market frames matched round 7, with one and three warnings respectively.
325 GPU tests passed, with three marked to do.

**Owner decisions** (quoted where the owner's words matter; agents'
choices are labelled as theirs)

- Invented stories. The owner, 13 December: "I don't know if there's any
  reason to keep the invented stories." Round 16 removed them and their
  visit controls. The murals and shared patio come from local knowledge.
  Keeping the generic house details (curtains, window plants) was
  Claude's choice; the owner has not ruled on them.
- The quieter whole-map view, with names and roof decorations waiting
  until 0.6×: kept. Asked by Claude whether to keep it and whether to
  merge, the owner answered on 13 December: "yes, do the quieter and
  merge".
- A Chrome test across four seasons and four views measured the 70,000-element
  limit on live SVG definitions. It saved 17–20 MB of JavaScript heap but
  raised long-task time on a return to a season from 0.4–0.5 s to 1.2–1.3 s.
  With the owner's approval, `39a0b2b` removed the limit on 13 December.

**After the review (rounds 11–13).** A review of the whole library after
regions found bugs, moot machinery and duplicated helpers; the owner
answered the review's questions on 13 December (comments on the review
doc, quoted): stills, "Seems ok to remove"; the square-tile recipe, "not
worth the distraction of a recipe"; angles, "my preference is degrees,
with the caveat some built in things use radians"; SVG stroke and font
names, "Yes migrate"; the per-frame tile limit, "I have no opinion on the
per frame limit. But less is more I suppose", which Claude took as
removal; placement snapping, "I have no opinion", which Claude left as
it is. Round 11 fixed the bugs, round 12 removed what was moot and merged
duplicates, round 13 removed stills and the tile limit. Each round left
every GPU frame of Powderhorn and the gallery unchanged.

**Bee Box, when it next updates its pinned dapple.** Stills are gone, so
in `beebox/`:

- CLI: delete `src/cli/commands/figure/{stills,stills-one}.ts` and their
  registrations and help in `command.ts`.
- Cache: delete `src/core/figure-stills-cache.ts` and
  `src/shared/figure-stills.ts`; drop the `_tmp/figure-stills/` sweep in
  `src/core/housekeeping.ts`.
- Compiler: drop stills fingerprints in
  `src/webapp/views/compiler/{sources,compile}.ts` and the then-unused
  `dappleRoots()` in `dapple-helpers.ts`.
- Module route: drop `stillsExportFor` and the `bbx:stills` export in
  `src/webapp/routes/figure.ts`.
- Frontend: drop `FigureStills`, `moduleStills` and the tile wiring in
  `src/frontend/src/lib/figure-dapple.ts` and
  `components/FigureView/{view,FigureMount}.tsx`.
- Guidance: update `src/schemas/figure.ts`, the package docs
  `bbx-commands-figure` and `dapple-doc`, and `docs/box-layout.md`
  (regions instead of stills); retire the `figure-dapple-stills` audit,
  the `docs/plans/dapple-tiles*` plans and the stills note in
  `docs/box/agent-changes.md`.
- Tests: delete the stills CLI, cache and compiler tests; drop stills
  cases from the housekeeping, figure-route and `figure-dapple` tests.
- Any box sketch that calls `v.still` draws an ordinary picture instead.

## The problem

The mural house on the Powderhorn map is 6.65 map units wide. At the old
closest view it gets 38 pixels. At 300 pixels the reader can see the
expressions on the masks and the tentacles of each jellyfish.

The extra work should start when someone goes there. The person drawing the
house should be able to add a painting without finding out which squares of
the map it crosses or which renderer the reader uses.

## What the experiment bought

See [Regions instead of tiles](2026-12-12-svg-plan.md#stage-4-layers) in the SVG plan
for the headed runs. The trial replaced clipped squares with local groups
of whole subjects and a few map-wide pictures. After the standard script,
live SVG held 72,601 elements against 122,988. Wheel pan went from 19 to
29 frames shown a second. Drag went from 32 to 29. On the GPU steady
animation fell from 26 to 19 and the approach to the mural took a frame
of 1,558 ms. Keeping ground and top tiles got that frame down to 692 ms.

Those are measurements of the experiment. The implementation below changes
the grouping rules, bounds and transitions. Measure it again before deciding
which version to publish. A drawing that costs nothing to record at a
distance still costs source bytes, declarations and an entry in an index.
After a visit it may occupy space in a cache.

## Stage 1, the sketch

One import, [regions](../docs/regions.md). Here the lettering and the bird
appear when the house is large enough to read them. The tree in front
always has the last word.

```ts
import { regions } from "@ianb/dapple/regions";

const block = regions<[Season]>({ key: "block" }, [
  {
    key: "house", box: { x: 20, y: 10, w: 32, h: 40 }, width: 24,
    draw: house,
    details: [
      { key: "letters", minPx: 60, draw: letters },
      { key: "bird", minPx: 120, fadePx: 40,
        box: { x: 24, y: 14, w: 8, h: 8 }, draw: bird },
    ],
  },
  { key: "elm", box: { x: 36, y: 16, w: 24, h: 36 }, draw: elm },
]);

// Inside draw. The camera's top left is (x, y) in world units.
const view = { x, y, w: v.width / zoom, h: v.height / zoom };
return v.at({ translate: [-x * zoom, -y * zoom], scale: zoom },
  block(v, { view, scale: zoom }, model.season));
```

Build the layer at module scope. The sketch owns pan, pinch, easing,
viewport cropping, the camera transform and any outer clip. The helper
sees a world rectangle and one positive uniform scale in logical canvas
pixels per world unit. No dependence on pixel density, CSS layout or
renderer scale steps. With a rotated camera supply a rectangle around
the visible corners. For unequal scales the sketch must choose the scale
that measures the subject.

**Width.** The box covers everything that could paint, even a patio or
a tall sign. Use its width by default, or give the width of the part
that matters. The whole subject counts even at the edge of the screen.
A detail starts at `width * scale >= minPx`. With `fadePx`, opacity
rises linearly from zero there to one at `minPx + fadePx`. At zero we
request nothing. Turning around retraces exactly the same sequence.
There is no previous zoom in the helper and no extra tick to settle.
A jump can still cross an entire fade in one frame.

**Paint order.** Base, its additions in declaration order, the next base.
A threshold controls visibility only. Overlap is ordinary and useful.
A later region can cover an earlier detail exactly as it covers the base.
The experiment let a group paint additions last and skipped one when that
would put it over a later subject. Here every detailed subject gets its
own picture and its additions go immediately after it. An author never
has to discover a "solo" flag to get a drawing back.

**Selection and grouping.** An index splits a list by the centers of its
boxes along the longer axis. A query skips whole branches and sorts hits
back into paint order. Boxes that touch count. Nothing is clipped to a
box. Detail can give a smaller box for a second test.

By default every base has a picture. For many small static drawings,
`maxSpan` allows a shared recording up to that width and height in world
units. Consider the last 24 groups, nearest in paint order first. Append
if the union fits and neither side has detail. Stop at the first group
that touches the new item and cannot take it. Thus the only subjects that
can trade places have disjoint ink. A large subject stays whole. One
visible corner can bring in every base in a group. Use this for ordinary
painting, leaving it off where hit padding, lights, erasure or compositing
make a picture boundary significant. A large number of detailed subjects
would give up much of this saving. Measure a forest before extending the
rule to pack around insertion points.

**Identity.** No sketch export or renderer primitive. The helper returns a
function of the supplied View, the current view and explicit dependencies.
Each call asks for self-sizing `v.picture` handles and returns ordinary
`v.place` nodes at (0, 0) in world coordinates. It keeps no handles, clocks
or cache. `place` options apply per placement, including to detail. A fade
multiplies that opacity. Use an enclosing group to fade a composite once.

- Give each layer a unique key. Leave `regions:<layer>` and
  `detail:<layer>` for its pictures. One key per subject would trip the
  GPU warning for a run that uses over 400 keys.
- Base identity in `deps` starts with the ordered list of member keys,
  serialized as JSON. Detail identity starts with the subject and detail
  keys. Reordering unrelated items or using punctuation in a key cannot
  substitute another subject's drawing.
- The remaining dependencies are the arguments after the camera. The
  helper passes them to every body as `draw(v, ...deps)`. Keep them plain
  and small. Split layers when their dependencies differ. Do expensive
  work inside a body. A pan, a fade or a night tint needs no new version.
  The usual eviction, renderer holds and stale capture checks apply.

**Checks.** Reject duplicate or empty keys within a declaration, invalid
rectangles, nonpositive or nonfinite widths, thresholds, fades and scales,
and detail boxes outside their region. There is no global registry to
detect a repeated layer key. Testing mode compares the recorder's
conservative ink bounds to each declared box when the body runs, including
each member of a group. It reports the keys and the measured extent.
The estimate includes strokes and effects, can overestimate text and
ignores clips. It cannot prove absence of occlusion or catch ink in a body
that was never visited. Ordering prevents the late-detail error by
construction. Test overlapping subjects on both sides of a threshold,
including a return visit. Equal or decreasing thresholds are valid.

## Looking at one spot

Use a **CLI contact sheet**. A sketch helper that draws the scene six
times on one canvas changes the camera, label layout, culling, hit tests
and picture costs. Enlarging a saved crop with `cli zoom` cannot ask for
more detail. Today, send a sequence of camera params, pin a snapshot at
each, and use `cli sheet`. The [example events](../src/examples/regions-tea-events.json)
show the zoom-only case. Powderhorn takes `view` as "scale centerX centerY".

Proposed convenience, still open: a `cli run` option that expands a spot
and list of scales into those ordinary events and calls the sheet maker.
Require an explicit mapping to a sketch's camera param. Label each cell
with the requested scale and active detail keys from the placements. Sample
just below and above each threshold and halfway through a fade. Include
the same scales on the way out. Decide whether to run each at the same
simulation tick before making a general command. A single sequence lets
traffic move, which is useful for testing reuse and less useful for art
comparison. No compulsory camera export.

## Stage 2, Powderhorn

The migration keeps the old zoom range first. Buildings, park extras and
trees sort by their feet. Roof decorations come next. Vehicles and people
still pass behind that layer. Masked highlights ask for the same pictures
twice. Roads, fixtures and signs can survive a change of season. The map
clip stays outside everything. Its source polygons and relief extend well
past that clip. Allow for those extents, the reach of joins on roofs,
shifted lettering and the winter hay. Use the experiment's 164-unit
grouping limit for the standing layer.

Then extend the camera to 32√2. Two additions use the mural facade's
width. The faces and jellyfish fade in from 54 to 72 px and the patio
from 96 to 128 px. Both are fully visible by 19.25×. At 22.63×, 32×
and 45.25× the reader can inspect the same details at larger sizes.
Reverie's board and posts were the first to fade on approach. Its
awning stays.

**Checks here.** Node recorder and SVG lowering, 1440 × 900, seed 42,
rasterized with Sharp. At opening, fit, the old mural limit, the northwest
corner, winter park and winter highlight, the largest mean absolute RGB
difference from the tiled version was 0.016% of full scale. Inspect the
pictures too, since a missing small subject could pass that comparison.
A whole-map audit with lights in all four seasons and a mural visit caught
undersized boxes. A separate approach recorded no detail at the old limit
or far away at 45× and none anew on immediate return.
This checks neither browser composition nor GPU output.

## Round 4, what to draw at each scale

Start with what the reader should find. At each step keep a shape they
can follow into the next view. Leave enough plain color around it that
the next mark will have somewhere to go.

| Camera | What to look for | What earns ink |
|---|---|---|
| Fit (0.42×) | Where is the park in the city? | The lake, open lawns, continuous streets, rows of roofs in the year colors. Hold street names and the roof decoration pass until 0.6×. |
| 2–4× | Which block am I on? | Names, shop signs, steeples, the rhythm of windows and doors, tree silhouettes. Leave the glass blank. |
| 8–16× | Which house am I looking at? | Curtains, window plants, door panes and the painted masks on East 35th Street. |
| Toward 45× | What can I make out up close? | The jellyfish below the masks, the slats in the patio chairs and the panes in neighborhood windows. |

Measure the part carrying the mark. A 1.8-unit window at 12 px gives a
0.16-unit sash just over a pixel. Try either side of that size and back
out again. Give a bigger change in silhouette or color a longer fade.
Use a tight detail box for a single subject, such as the painted band
on the mural house. Keep marks that must tuck under an eave inside the
house drawing. When those marks arrive together across thousands of
houses, switch between two grouped layers in the same order. The near
one records smaller neighborhoods (48 units across instead of 164).
This costs a second index and some first-visit work, and keeps the
distant groups intact. The existing helper covers both cases.

**Round 5, when to lose the names.** At 5.66× the reader can already
read the street and the place. Fade street names and roof name boards
linearly from there to 11.31×. Even a smaller board can cover nearby
details. Keep the architecture, including awnings, clocks and
letters on the building itself. At street scale record each board with
its roof. On approach place it separately just after that roof, posts
and all. At zero opacity request neither boards nor street names.

**Round 6, lettering audit.** Both “Listen 2 Us Studio” and “The People's
Way” were painted with the George Floyd Square memorial. The market board
was painted with street furniture. Each set of names now fades in its
original position in the paint order. This includes the cemetery pointer
and its backing. The memorial, wall paintings and shop fronts stay.

Approximate type sizes in canvas pixels at the two zoom stops, rounded.
Lettering attached to an object scales with it. In particular the green
MIDTOWN letters and their night lighting belong to the tower. They can
fill the width of the view, as can a long parade banner.

| Pass | 11.31× | 45.25× |
|---|---:|---:|
| Streets, roof name boards and posts, square names, Midtown Global Market board | absent | absent |
| Local favorites, pin numbers (hit radius stays at 42 px) | 45 | 45 |
| Hover, parade speech, sled announcer | 12, 11, 12 | 12, 11, 12 |
| Key, buttons, cards, mural thumbnails | screen size | screen size |
| Fire Arts, Hothouse, Southside, Taco Taxi, warming house | 11–41 | 43–163 |
| Tower MIDTOWN by day and night, parking P | 72, 63 | 290, 253 |
| Bus route badges and stop T symbols | 29, up to 25 | 118, up to 99 |
| Parade signs and banners, fair signs and notes, sled lettering | 9–34 | 37–136 |

In Node, the captured SVGs for the Fire Arts approach show the square
labels at half opacity at 8.49× and gone in frames 18 and 19. The
separate market visit gave the same fade and restored the board on
return. This checks the drawing instructions. The saved round 5 GPU
close-up transcript and the round 6 replay both report the same four
cost warnings at frames 10, 11, 12 and 15. The market visit warns on
frames 14, 16 and 17 about the size and redraw cost of buildings, with
identical warnings before and after the label changes.

### What the extra ink costs

The close-up measurements here and in later rounds predate the round 16
art changes. The maple and dock identify camera positions in those runs.

Node replay against 36e7192, summer, seed 42, 1440 × 900, ratio 1.89028.
Start at opening, then visit the rows in order. Three draws per camera,
simulation held still. Medians over five fresh processes per version.
Preparation sums recording, lowering and encoding on the stub device.
New shapes count drawing leaves in the frame and newly recorded pictures,
excluding placements. Placed shapes expand every picture in the frame,
including offscreen members of selected groups. Neither measures visible
pixels or time on the GPU.

| First draw | Preparation ms, before → after | New shapes | Placed shapes |
|---|---:|---:|---:|
| Fit | 832 → 726 | 14,593 → 13,864 | 31,096 → 30,163 |
| 4× (210, 1700) | 12.6 → 16.9 | 25 → 69 | 4,412 → 4,412 |
| 8× same block | 66.3 → 71.8 | 2 → 1,065 | 3,091 → 3,109 |
| 16× same block | 66.1 → 69.3 | 2 → 2 | 2,229 → 2,245 |
| 45.25× mural (782, 1455) | 231.7 → 230.5 | 837 → 938 | 3,120 → 2,982 |
| 45.25× maple (410.45, 1351.25) | 14.0 → 25.6 | 205 → 393 | 3,795 → 3,204 |
| 45.25× dock (601.4, 1250.65) | 223.7 → 232.1 | 205 → 430 | 3,380 → 3,270 |
| 8× (785, 635) | 45.0 → 50.0 | 18 → 612 | 2,617 → 2,665 |
| Back to fit | 16.8 → 12.1 | 8 → 8 | 31,096 → 30,163 |

With street names and roof decorations restored at fit, three control
runs gave 825 ms with exactly the old shape counts, 852 compiled chunks
and 32,355,920 upload bytes. No close-up detail recorded there.
Some lettering now waits until 4× in this tour. Both versions
compiled and uploaded nothing on return. Loading the bundle itself
rose from 170 to 182 ms and Node heap after collection from 21.5 to
24.3 MB (seven imports each in fresh processes).

At the first 8× block, 608 of the 1,065 new shapes are trim. The rest
include the bases recorded in the new groups. A trial reusing the wide
groups with a near/far dependency recorded 2,193 shapes there and needed
1.43 MB of uploads on return. The smaller groups cost more placements.
Check the switch at 6.67× and close panning in both live renderers.

### Round 4 headed and the round 5 replay

Frames shown per second, median of three. GPU steady held at 44 and
pan at 41–45. On the mural visit, fit rose from 16 to 21 and return
from 27 to 34. The new tour ran at 49–60 up close and 32–36 back out.
SVG ran at 58–60 up close, 38 at first fit and 47 after panning.

| SVG standard | Wheel | Drag | Pinch in | Settle | Settle out |
|---|---:|---:|---:|---:|---:|
| Round 2 | 34 | 30 | 35 | 59 | 36 |
| Round 4 | 27 | 45 | 28 | 50 | 46 |

Settle had 14 frames over 20 ms, up from two. Wheel input to present
rose from 90 to 212 ms at the median. Wheel frame medians for recording, lowering
and patching rose from 1.8/0.9/2.1 to 2.4/1.1/2.6 ms. One 84 ms wheel
frame spent 60 ms in style and layout.

In Node with linkedom, identical input stayed at 1.19–2.38×. Both
versions changed the same number of DOM elements every frame and had identical
markup at each step end apart from the lettering picture's name. No
trim or second grouping entered the scene. Across four interleaved runs
each, median record + lower + patch took 4.91 → 5.06 ms for wheel,
3.64 → 3.35 for pinch in and 2.29 → 2.21 for settle. Browser layout
and input queuing still need a headed comparison.

Two round 4 runs recorded 521 standing pictures instead of 601. Moving
one wheel event past pointer-down reproduced both that count and the
missing drag in Node. The wheel cleared the press, leaving the pinch
over a different neighborhood. Round 5 shifts the drag origin with the
pan and suppresses the click. Both event orders now reach 601.

## Stage 3, work for the renderers

### Where the time went

On the first regions branch (2cadf82), the headed standard run showed
17.3 frames/s steady against 26.3 with sketch tiles. Across the run the
median present took 57.2 ms against 36.7. Lowering took 2.3 vs 1.8,
encoding 4.6 vs 3.1 and atlas preparation 0.8 vs 0.7. That leaves most
of the gap outside the CPU phases. On the first deep approach, by
contrast, 1,498 of a 1,521 ms present went into lowering.

The outer map clip makes every placement an isolated layer (R7). Only
pictures with at least 1,024 recorded nodes can keep their layer after
two identical views. At opening only one mesh placement reused a layer
on frame three. A warm cache of triangles still draws those triangles.
Two things made that expensive.

- The standing art alone went from 48 mesh batches to 142 at opening.
  At fit it went from 104 to 360. The old mesh pass used its **widest**
  multisampled color and depth targets, 512 rows tall, for every band.
  Even a bird a few pixels across cleared and resolved a whole attachment.
  A viewport restricts drawing, but the resolve covers the attachment.
- The old path cleared a placement texture, drew each mesh band into
  separate targets, composited the resolve over the empty texture, then
  composited that placement through the map clip. The map-wide layers
  made the extra composite particularly expensive. The frame-0 warning
  at ratio 1 charged 11 M of 21 M pixels to unattributed work, which
  includes these band composites.

The table counts commands sent to a **stub device** by the Node renderer
at 1440 × 900, ratio 1.89028, seed 42. Opening and then fit, third identical
frame of each, with the same camera and artwork as the comparison runs.
Attachment area sums each multisample pass's width × height before the
4× sample factor. It measures the size requested, not physical traffic
or time on the GPU. Passes count all renderer passes.

| View | Version | Passes | Attachment area, M px | Composited, M px | Indexed triangles, M |
|---|---|---:|---:|---:|---:|
| Opening | Sketch tiles | 687 | 94 | 23.6 | 1.81 |
| Opening | First regions | 1,051 | 428 | 68.0 | 1.22 |
| Opening | Round 2 | 280 | 56 | 36.4 | 1.15 |
| Fit | Sketch tiles | 938 | 123 | 6.0 | 2.69 |
| Fit | First regions | 2,189 | 875 | 23.1 | 1.81 |
| Fit | Round 2 | 571 | 42 | 11.9 | 1.73 |

### One mesh batch can supply a placement layer

In `draws.ts` and `mesh-pass.ts`, an isolated picture made of exactly
one mesh batch can resolve directly into its pooled layer. Up to 512 px
on each axis we keep matching multisample attachments in 64, 128, 256
and 512 px buckets per axis. Larger placements copy each band's resolved
rows into the layer (23 copies at warm opening). Every pixel, including
transparent gaps, comes from the cleared band. The layer still composites
once with the placement's clip, opacity, tint, multiply, erase and blend.
A batch among other drawing still blends over its target as before.
The clip's bounding rectangle narrows both the geometry query and the
still-layer key. The exact clip remains on the outer composite.

The extra attachments cost at most 29.5 MB by the renderer's accounting,
age out like the bands and go on release. The opening run held 79.3 MB
of mesh targets against 56.6 MB before. At ratio 1 the opening frame
charged 10.6 M composited pixels against the unchanged 15 M budget.
There is still more layer area than with sketch tiles. Check copy cost
and actual frame rate before deciding whether this is enough.

Replaying the six camera events through CostWatch on the stub device
still gave two warnings at ratio 1. Frame 3 redrew 2.0 M tile pixels
for standing art, as before. Frame 4 composited 25 M pixels on the
winter switch. The earlier frame-0 warning used to suppress this one
because the same entry topped both lists. Winter land contains tinted
pixel pictures that take the ordinary tile path. Its first paint includes
about 16 M pixels of unattributed layer work. This patch leaves that
fallback, the warning thresholds and the accounting unchanged.

### A first visit at a new scale

At 45×, two runs of 118 and 69 nodes brought in distant parking lots
with the streets. Compiling those runs took about 690 ms. An even larger
cost was invisible to the chunk timer. Three offscreen lake clips took
about 850 ms to check at flattening step 128. Each flattened curve has
many more vertices than its 45 path commands suggest. The ear clipping
loop tested each candidate triangle against points still in the ring,
allocating temporary arrays and objects for the tests.

- `mesh-geometry.ts` tests the same three oriented sides in place, keeping
  the same ear order, including doubled corners of bridges across holes.
  The three clip checks took about 110 ms in the same isolated probe.
- `mesh-compile.ts` lazily bisects a wide run in paint order. Stop at one
  node, a run of entirely unknown reach, or a box spanning at most 2,048 px
  at the flattening step (4,096 at the minimum step to keep longer runs at
  fit). Mixed runs separate around text, backgrounds and placements.
  The same tree serves every view and step. No stroke, fill, dash, scope
  or individual path is cut.
- `mesh-place.ts` visits matching leaves under the actual transform and
  clip boxes with the existing two-device-pixel margin. The existing mesh
  cache keys geometry by node sequence and step and charges the same
  buffers. Clip eligibility still sees the whole program. A nested
  picture's fallback decision still inspects hidden leaves when necessary,
  using the same chunks the draw will reuse. No new raster reuse policy.

Node replay as above, then the four approach scales, away, back and fit.
Single runs, rounded CPU lowering ms and requested mesh uploads. A stub
does not measure validation, queue time, copy speed or the displayed result.

| First view | Before, ms | Round 2, ms | Upload before, MB | Upload now, MB |
|---|---:|---:|---:|---:|
| Fit after opening | 623 | 723 | 25.9 | 32.4 |
| 5.66× | 561 | 151 | 19.2 | 5.8 |
| 11.31× | 757 | 102 | 21.8 | 3.2 |
| 22.63× | 1,236 | 153 | 28.7 | 5.0 |
| 45.25× | 1,971 | 235 | 37.4 | 6.6 |
| Return to fit | 1,630 | 26 | 75.5 | 0 |

Opening shifted from 1,363 to 1,048 ms. More of the map now waits until
the first fit, which compiled 852 chunks against 418. The return compiled
zero against 625. In a separate replay with ticks and a close pan, the
first 45× took 239 ms and the return to fit took 27 ms, also zero uploads.
These numbers do not establish headed parity.

### SVG definitions

This round 2 experiment predates the browser measurements and removal
of the count limit in `39a0b2b`.

The first branch held 63,453 elements after the headed standard script.
A whole-map tour in Node with linkedom, from opening to fit, to the mural,
back to fit and through four seasons, grew from 33,971 definition elements
at first fit to 126,755. Try 70,000 **definition elements** per live SVG,
about two whole seasons. Count each tree once at creation. Keep the
600-frame age limit too. Mark every reference from the body transitively.
Drop the oldest frames of last use together, including ties, until under
budget or only the current frame remains. A dependency is as recent as
every parent that needs it. Removal releases the DOM node, key lookup
and recorder hold together.

The same tour peaked at 69,671 definition elements. Peak Node heap after
forced collection fell from 477 to 333 MB. Returning to a retained season
took about 3 ms to lower and patch. Returning to an evicted one cost
211–462 ms. Browser DOM memory and timing need a separate measurement.
An element count does not bound the bytes of a long path or embedded image.

### Round 2 on the GPU

Powderhorn, headed, median of three runs. Frames shown per second
with the worst frame in milliseconds in parentheses where recorded.

| Step | Tiles | Round 1 | Round 2 |
|---|---:|---:|---:|
| Steady animation | 26 | 17 | 44 (24) |
| Wheel pan | 23 | 16 | 42 (18) |
| Drag pan | 28 | 18 | 45 |
| Settle out | 27 | 16 | 44 |
| Season change | 8 (933) | 8 (517) | 26 (375) |
| Highlight | 24 | 15 | 36 |
| Journey, out to whole | 26–27 | 18 | 38 |
| Approach the mural | 48 (458) | 5 (1508) | 50 (175) |
| Back to fit from mural | 0 (1417) | 1 (983) | 27 (34) |

All comparison renders were within 0.06% of round 1. `examples:check`
passed. SVG was unchanged on the standard script, which stayed below
the definition budget.

### Round 3, chunks without triangles

Subdivision isolated a background and a label. Each retained 80 bytes
of paint and 16 of stops for an upload that never happens. The background
draws a fresh quad and the label uses glyph buffers. Neither test scene
placed a nested picture. Chunks without indices now keep their commands
and shape IDs without allocating upload arrays. A failed frame drops new
ones along with its uploads. Unused commands age out after 120 frames.
On a stub device both cache checks failed before the fix and passed after.
The Powderhorn replay still compiled and uploaded nothing on return to fit.

### Round 7, season changes up close

The map places several pictures under the same key, `regions:land`.
Two are each a single image inside a transform. In `street-art-tea.ts`,
spring and fall tint the canopy. Winter tints both canopy and hillshade.
Summer uses opacity alone. The night multiplier and the map clip go on
the outside. `mesh-place.ts` can apply those after querying visible runs.
But `placeRefusal` in `mesh-compile.ts` rejects a tint or multiply **inside**
the picture before that query. A pixel image with opacity alone can draw
as a textured rectangle.

The requested 45.2548× is just off the scale ladder. At the next step
the canopy would need 43,477 × 88,687 device pixels. `turns.ts` refused
that layer at frame 10. It was never allocated. `place-pictures.ts` drew
each 2,048 × 2,048 cell touching the view at the exact scale. The maple
view fits one canopy cell but crosses both grid lines for the hillshade.
Each cell draws the image into its own layer (`lower.ts`), then colors it
over the cell. `draws.ts` counts that inner composite as unattributed.
At frame 12 that accounts for all 5 × 2,048² = 20,971,520 unattributed
pixels. Laying the land pictures onto the map costs another 3,888,000.

For a top-level picture containing just one axis-aligned tinted or
multiplied image, `place-pictures.ts` now draws a temporary crop when the
whole layer exceeds the size limits. It keeps the exact tile coordinates,
both color passes and their rounding. The clip box limits the crop and
the actual clip still applies once outside. The source texture serves
each new view. No partial cell enters the cache. Smaller layers, mixed
drawings, rotations and the warning budgets keep their old rules.

Node replay of `r4-close`, seed 42, 1440 × 900, ratio 1. The stub device
reproduced all four reported warnings before the change. Counts below
are millions of device pixels, before → after, including work that
`budget.ts` exempts on a picture key's first paint.

| Frame | Land tiles drawn | Whole frame composited |
|---|---:|---:|
| 10 spring maple | 4.19 → 0 | 11.16 → 8.26 |
| 11 fall maple | 4.19 → 0 | 11.15 → 8.25 |
| 12 winter maple | 20.97 → 0 | 27.89 → 9.51 |
| 13 winter dock | 25.17 → 0 | 31.24 → 8.66 |
| 14 winter homes | 12.58 → 0 | 18.63 → 8.64 |
| 15 highlight homes | 0 → 0 | 8.09 → 10.68 |

Only frame 15 still warns. On the second identical view, `mesh-still.ts`
keeps the streets for reuse. `renderer.ts` charges every saved raster to
tile area, including that 1440 × 900 mesh layer. Its first save at frame
11 is exempt. Roads have no season dependency. Frame 15 also shows the
tradeoff for land. With the old cells already warm, sampling two crops
costs 2.59 million extra composited pixels. Check winter idle and pan
in Chrome. These counts measure neither GPU time nor image agreement.

**Market visit.** All three `r6-labels` warnings remain in the replay.
`besideGreenway` cuts a hole for the trench. These clips have two rings
and `clipRing` accepts one simple ring. Frame 14 saves 3.22 million
pixels for houses 8 and 5 at 11.31×. At 45.2548×, house 5 exceeds the
layer limit (4,053 × 9,228) and draws 6.73 million pixels in two tiles
at frame 16. Frame 17 saves 1.27 million pixels across four standing
groups on the return to 5.66×. These are real costs when changing scale.
They predate the lettering changes and give no reason to drop the clip.
Check a live zoom here if it stalls.

### Round 8, changing seasons

**At the maple.** In the round 7 headed GPU run, the three switches
took 257 ms input to present at the median and 285 ms at worst. Phase
times from the corresponding long frames in the median run, in ms.
The first switch lands on the boundary that the report calls summer.
Recording includes the view. Rendering includes lowering and encoding.

| Switch | Record | Render | Of which lower | Of which encode |
|---|---:|---:|---:|---:|
| Spring, 1.5 s | 80 | 209 | 126 | 77 |
| Fall, 2.7 s | 74 | 174 | 122 | 48 |
| Winter, 3.9 s | 67 | 139 | 91 | 44 |

Preparation peaked at 0.2 ms. The regions helper already queries the
camera before asking for pictures. In this run a new season at the maple
needed five land recordings, seven nearby batches, two park-top batches
and the visible detail. The expensive work was inside the land recordings.

- **The same pixels under a new tint.** `canopy-piece` took 191 of
  the 200 ms spent recording land over the three switches. It generates
  1,920 × 3,918 pixels in JavaScript. No file is decoded. The season
  changes the placement inside the enclosing picture. While that picture
  was reused, its body never asked for the image again. At 30,090,240
  bytes the image alone exceeded the 16 MiB idle recording budget.
  The table forgot it even though the parent still held the bytes.
  The next season refilled both canopy and hillshade and gave the GPU
  cache new identities. In Node, premultiplying and issuing stub writes
  for the canopy took 43–77 ms of encoding per switch.
- **The same lake outline.** Before culling, the mesh path checks every
  clip in a new version. At flattening step 128 the shore has 4,886
  points. Spring and fall each triangulated it three times for the
  ripples, even offscreen. Winter checked it once and compiled it again
  with the ice. Ground alone took 99–120 ms to lower in Node.

**Changes for all sketches.** No new regions API. The recorder gathers
direct placements as it counts nodes. Each frame it visits recordings
in reverse creation order, passing the parent's last use to its children.
This reaches nested pictures without walking their drawing again. Each
idle recording counts once. On ties parents leave first, so a tiny
idle wrapper cannot retain a dropped image. Testing mode can now name
a stale nested fill directly. The idle budget and audit schedule stand.

The mesh cache keeps one successful clip triangulation of 256 to 8,192
points per renderer. Eligibility and compilation can share it only when
every transformed, flattened coordinate matches exactly. A changed ring
still has to pass the full check. The numeric payload costs at most
320 KiB, counted in `meshCpu`, and goes on full release. A different
large clip can displace it. Ground now takes 0.9 ms in spring and fall
and 7.1 ms in winter, including the ice drawing.

**At street scale.** The round 5 headed standard GPU run spent 279–342 ms
lowering and 55–111 ms encoding on the long render frames. In the Node
replay 163 visible standing batches change on each new season. Their
mesh chunks alone took 212–291 ms. Stroke compilation now emits triangle
indices directly and transforms anchors and offsets together, avoiding
temporary arrays per segment. Vertex packing reads the six values
directly. The same batches took 161–205 ms. These new versions still
need 22–28 MB of mesh uploads per switch across the scene. On returning
to summer, 112 standing batches recorded again. There is no guarantee
that four seasons fit.

**Node replay.** Median of three runs per build, seed 42, 1440 × 900,
ratio 1.89028. The maple sequence starts at 45.2548× after opening.
The standard gestures sampled in Node settled at 1.1892× around
(500, 1626). Switches are 72 and 60 ticks apart respectively.
Times in ms on the first changed frame, round 7 → round 8. Total is
the median sum of record, lower and encode on a stub device. It excludes
real GPU execution, browser scheduling and presentation.

| View and season | Record | Lower | Encode | Total |
|---|---:|---:|---:|---:|
| Maple spring | 56 → 4 | 139 → 9 | 78 → 0.4 | 274 → 13 |
| Maple fall | 56 → 3 | 136 → 8 | 45 → 0.2 | 239 → 11 |
| Maple winter | 54 → 3 | 107 → 12 | 45 → 0.2 | 205 → 15 |
| Standard winter | 99 → 28 | 260 → 193 | 82 → 4 | 441 → 225 |
| Standard spring | 107 → 42 | 353 → 242 | 47 → 3 | 507 → 287 |
| Standard fall | 101 → 40 | 337 → 229 | 47 → 3 | 484 → 271 |
| Standard summer | 96 → 20 | 341 → 121 | 47 → 2 | 484 → 142 |

Image uploads fell from 30,309,624 bytes to zero on every switch in
both replays. A renderer that releases an idle texture can still need
another upload. Live SVG already holds versions through its definitions.
The round 5 standard SVG run spent about 40 ms recording and 36 ms
each lowering and patching on spring and fall. Expect those costs to
remain. Serialized live SVG matched at the switches in Node. For the
16 close and 23 market frames, mesh array hashes, work counters and
warnings matched round 7 in the stub replay. The GPU captures agreed.
Headed standard and maple results are in [Before merging](#before-merging).
SVG wheel pan went from 27.5 to 30.7 frames/s. Season change held at 51.

### Round 9, the whole map

**Headed evidence.** The latest fit timings here are from round 4's
visit and round 2's journey. Round 8 measured standard and maple.
In Chrome the first second at fit showed 21 frames on the GPU and 39
in SVG. The return showed 34 and 47. With the camera still after that,
traffic continued at 37 and 60. Journey's first whole map showed 20
on the GPU, with 387 ms lowering on the longest render. Visit's median
run gives the following breakdown in milliseconds. The first column
uses phase maxima within fit. These can fall in different frames.

| Work | First fit, peak | Steady after return, median |
|---|---:|---:|
| GPU recording | 44.6 | 1.9 |
| GPU render through validation | 383.9 | 27.2 |
| Of which lowering | 341.6 | 1.5 |
| Of which encoding | 20.1 | 3.4 |
| Of which atlas preparation | 2.4 | 0.4 |
| SVG recording | 44.5 | 2.4 |
| SVG lowering | 38.3 | 0.6 |
| SVG patching | 37.8 | 1.3 |

Most of the steady GPU interval lies outside those CPU phases.
In SVG a 228 ms long frame spent 96 ms in style and layout. A second
97 ms frame spent 77 there. On return, style and layout took 84 and
68 ms on two long frames. The definitions were already available.

**Replay.** Round 8 (e639bf0) and round 9, three interleaved runs per
build in Node, seed 42, 1440 × 900 at ratio 1.89028. Open, request
`0.42 500 1100`, visit the mural in four steps and return. Tick traffic
throughout. Medians in ms, with steady samples starting at the eighth
frame at fit. GPU uses a stub device. SVG uses linkedom, which does no
browser layout or painting. Total is the median sum of record, lower
and encode or patch, excluding atlas preparation and presentation.

| View | Record | Lower | Encode or patch | Total |
|---|---:|---:|---:|---:|
| GPU first fit | 51 → 51 | 292 → 230 | 9 → 9 | 353 → 290 |
| GPU steady fit | 2.4 → 2.3 | 2.3 → 1.8 | 2.1 → 1.4 | 7.1 → 5.5 |
| GPU first frame back | 3.2 → 3.1 | 2.4 → 2.7 | 2.2 → 2.7 | 7.9 → 8.5 |
| GPU steady back | 2.3 → 2.2 | 1.7 → 1.5 | 2.0 → 1.4 | 6.0 → 5.1 |
| SVG first fit | 50 → 50 | 47 → 34 | 53 → 38 | 150 → 122 |
| SVG steady fit | 2.2 → 2.3 | 0.6 → 0.6 | 0.8 → 0.7 | 3.6 → 3.6 |
| SVG first frame back | 3.9 → 2.8 | 0.7 → 0.5 | 1.0 → 1.0 | 5.6 → 4.3 |
| SVG steady back | 2.0 → 2.0 | 0.6 → 0.5 | 0.7 → 0.7 | 3.3 → 3.3 |

**What stays still.** The camera settles at 0.420448× around (500,
1121.5). An unchanged model and params normally let the browser skip
drawing altogether. Powderhorn keeps ticking. As a control, forcing
repeated renders of one frozen model gave the same steady pass and
triangle counts as moving traffic below. Live SVG still lowered and
compared the 560 body elements, with zero changes once motion detection
settled.

**First fit on the GPU.** Of 246 new recordings, 240 are standing
groups. The renderer compiles 541 chunks and uploads 31.32 MB. Buildings
and trees account for 22.52 MB and roads 6.20 MB. No new pixel images.
In a CPU profile the builder's vertex writes and the pairwise edge tests
for polygon fills stood out. The builder now packs directly into a growing
buffer, copying bits as integers and trimming to the charged size. For
small rings the simplicity check reuses endpoints and skips edge pairs
with disjoint boxes. Touching boxes still get the segment test. Standing
chunk time fell from 175 to 136 ms and road chunks from 50 to 34 ms.
The upload size stayed the same.

The same changes help at street scale without retaining more seasons.
Repeating the round 8 standard replay, first switch totals in ms were
221 → 218 winter, 275 → 232 spring, 274 → 225 fall and 145 → 105 back
to summer. Winter lowering was essentially unchanged at 186 ms.

**Steady fit on the GPU.** Zero chunks compiled or uploaded, yet only
the streets reused a still mesh layer out of 450 mesh placements.
The map clip already forces the smaller pictures to draw into separate
layers. Now a picture with at least 32 nodes in such a layer can keep
it on a repeat at the same transform and visible rectangle. The placement
clip, tint and opacity still apply at composite. Plain small placements
still share batches. Keep at most 256 extra layers of at most 16,384
device pixels each. Saving all at once cost 2.6 M tile pixels including
the streets. Spreading the copies over six frames, at most 48 saves per
frame, kept that transition within the existing budget in the replay.
A move drops the layers after a frame away. Both versions compiled
nothing on return, but the first frame back still drew 2 M triangles.

| Per steady fit frame | Round 8 | Round 9 |
|---|---:|---:|
| Reused mesh layers | 1 | 257 |
| Kept raster storage, MB | 5.56 | 11.28 |
| Render passes | 471 | 215 |
| Indexed triangles | 1,689,946 | 307,249 |
| Multisample attachment area, M px | 40.35 | 37.74 |
| Composited area, M px | 11.52 | 11.52 |

Land still composites 3.76 M pixels, standing art 1.98 M, roads 1.20 M,
murals and fixtures 0.98 M each. Traffic moves between roads and houses.
A single flattened map would put it on the wrong side of one of them.
No alternate drawing, new helper option or change to scale thresholds.

**SVG.** First fit adds 471 definitions, bringing the live drawing to
33,755 elements including 560 in the body. Lowering skips needless
attribute copies and the patcher only searches for URL references where
the prefix occurs. Once settled, five SVG layers separate traffic and
other movement from the still art. The body is still lowered and compared
each tick, with about 165 changes and zero new definitions.

After two ticks the motion detector changed the split from six layers
to five. Patching by layer index removed hundreds of unchanged `<use>`
elements, each with an instance of its picture. When the layer count
changes, keep a layer sharing a majority of distinct picture references
with its counterpart in place by adding or removing siblings around it.
The first SVG still holds the definitions. In a separate identity check
with 120 opening ticks, 434 of 477 uses survived that split, up from 37.
On return from 45×, 455 survived the next regrouping, up from 58.
The first split went from 530 to 126 body changes. Its Node patch time
was still 1.3 ms, and lowering on that tick rose from 0.6 to 9.6 ms
before the patch. Check the second layout stall in Chrome.

**Agreement.** The 16 close, 23 market and 34 journey frames matched
round 8's compiled mesh bytes at ratio 1. The close and market work
counts and warnings matched too. Journey covers opening, ten frames
at fit, a trip to the northwest corner and ten more at fit. All 34
saved SVGs, their Sharp pixels and live SVG markup matched. Check the
GPU pixels through the cache warm-up and repeat the three headed scripts
on both renderers before drawing conclusions about displayed frames.

### Round 18, decisions from the round 18a measurements

Medians of three Chrome loads per arm. Powderhorn used a 2722 × 1701
backing. These comparisons predate the new canopy.

**Remove mesh sequence matching and serial boundaries.** There were zero
cross-list hits on every visit and seasons run. Here the arrows go from
sequence matching to runs of at most 128 siblings, cached by array identity
and flattening step.

| Journey | Compiled MB | Uploaded MB | Retained chunks | Heap after GC, MB |
|---|---:|---:|---:|---:|
| Visit | 97.718 → 97.494 | 97.502 → 97.275 | 1,324 → 1,156 | 48.02 → 47.16 |
| Seasons | 208.727 → 209.197 | 208.634 → 209.104 | 876 → 723 | 57.18 → 56.29 |

The synthetic case did lose sharing. Its 20 hits went to zero and both
compilation and upload rose from 711,080 to 1,845,800 bytes. Reusing
a recorded scope still shares its runs. Copying nodes into another list
no longer does. Return to fit compiled and uploaded zero bytes either way.

**Remove the post-pinch glide.** Keep button glides and preset zooms.
Arrows go from settling on a scale step to stopping on the last input.

| Pinch | Final zoom | Stable after gesture, ms | p95 input latency, ms | Post-pinch tiles, MP |
|---|---:|---:|---:|---:|
| Market | 11.314 → 10.640 | 642.9 → 78.5 | 123.7 → 123.3 | 48.126 → 7.537 |
| Winter | 45.255 → 42.560 | 558.0 → 24.0 | 30.1 → 28.2 | 9.260 → 4.630 |
| Houses | 6.727 → 7.156 | 559.3 → 23.2 | 35.5 → 30.4 | 9.260 → 4.630 |

The late 77.9 ms market presentation gap disappeared. The market board
remains faintly visible at 10.64×. Late compositing rose from 21.780
to 22.543 MP/frame and mean start to GPU finish from 9.9 to 12.1 ms.
Both arms submitted 30 frames in the last half second. Winter still
cropped 888.983 MP after the pinch in both arms.

**Keep SVG `sharedLayer`.** With majority-overlap preservation versus
without it, style work in the 500 ms after regrouping took 4.7 versus
59.6 ms at first fit and 4.2 versus 55.0 ms on return. Whole-phase style
took 88.2 versus 138.9 ms and 68.8 versus 113.9 ms respectively. Opening
was inconclusive. Return presentation gaps were longer with preservation
(263.6 versus 199.9 ms), so only the style saving is demonstrated.

### Round 18b, coverage and canopy

**Mesh edges.** Keep four samples and the existing 5% parity threshold
for the representative scenes. The dense circles measure equality across
the bake boundary separately (RENDERER.md, R7 and Parity). An ordinary
fallback ends a batch, replays open clips and can send a nested placement
through tiles. A CPU walk at fit counted 17,574 filled shapes with bounds
touching the viewport and at most eight device pixels across and tall,
in 4,642 stretches among visible shapes in meshable pictures. Those are
candidate shapes, not measured pass counts. The minimum flattening step
of eight spans many actual scales. A general fix needs placement-scale
selection and batched coverage in paint order, with clip, nesting, cache
and performance checks.

**Canopy.** At fit the raster costs one placement versus 303 for the
stroked rings. In a Node CPU probe, median cold recording and compilation
took 52.5 versus 91.9 ms (nine fresh recordings after warm-up). Including
premultiplication with stub texture writes brought the raster to 91.6 ms.
Warm recording and mesh placement took 0.013 versus 1.23 ms (60 frames,
excluding ordinary lowering of 37 unmeshed rings). No GPU timings here.

Keep the raster through the opening √2×. Over the next octave blend into
the original outlines, with the 2.2-unit stroke the raster approximated.
The foreground covers a fraction of the target alpha. Reduce the raster
behind it by the amount needed to keep overlapping interiors at that
alpha. From 2√2× only visible batches of opaque polygons draw, under
one seasonal opacity. Color both terrain images at the outer placement
so neither winter image requires a private crop. Check the blend, tint,
winter work and cold return to the overview on the GPU.

### Open before shipping

- Verify the fix on the GPU. Compare captures with main and inspect
  lettering, clip edges, overlapping roofs, highlights, partial bands,
  dusk and return visits. The saved first-branch captures against main
  differ by at most 0.4741% at more than 24/255 in any channel.
- Decide whether the extra multisample storage is worth the savings on
  the owner's machine. Keep publication of the map pending GPU evidence
  and owner approval.
