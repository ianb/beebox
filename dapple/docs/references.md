[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Drawing from image-model references
<!-- Produced from dapple/facts/references.yaml at threshold topic; edit the base, not this file. -->

Covers `dapple partmap` (pieces, outlines and a rig from a part map); prompts for the image model.

## When to reach for an image model

Draw by hand what has rules you can measure: layout, diagrams, data,
pattern, ornament, scenery, type. Reach second for an image model when a
drawing needs a familiar character (a person, an animal, a face) with good
proportions and gesture: drawn by hand those come out naive. Then let code
keep what the image model is bad at: exact positions, consistency from
image to image, motion, interaction and editability.
An image that never moves or changes can come from the image model whole:
give it a simple diagram of the layout (an image of a figure holds layout
best) and a guided request.

## The method

The method, one small image-model step at a time, each checked before the next:
1. **A reference:** the subject in a clear side view on a plain
   background (a photo, or a black silhouette for a puppet).
2. **A part map:** the image model edits the reference into the same
   image with each part one flat pure label color on white. Pick label
   colors far apart (pure red, green, blue, yellow, cyan, magenta, orange,
   purple, white for background); split near and far limbs into separate
   parts if they will move.
3. **Optional design steps**, each an edit of the part map at the same
   framing: a redesign ("each part as one bold cut-paper shape"), more
   poses (key poses, then in-betweens from two neighboring poses), or
   separate pieces ("only the far arm, whole, including what the coat
   hides").
4. **Read the map with code** (`dapple partmap`): pieces, outlines, colors
   and, if the labels name parents, a rig. Draw and pose them in the figure.

Check every generated image before building on it. Blend it over the step
before (`magick a.png b.png -compose blend -define compose:args=50 -composite check.png`)
and look: the subject should not have moved or changed size. `dapple partmap`
prints the overlap between the map's silhouette and the image's; under
0.9, ask again. A small, constrained edit keeps the framing; "redraw this
as a poster" moves the subject. Never estimate positions from an image by
eye and build on them unchecked: measure them from a map, or overlay your
construction on the image.

## Requests

Requests that worked (each names the output file and the size):
- **Part map:** "Edit the attached image into a color-coded part map:
  keep the exact same framing, position, size, pose and outline; do not
  move or redraw the subject. Fill each part with one flat pure color, no
  shading, no outlines, no texture: <part>: pure #FF0000; …; everything
  else pure white #FFFFFF."
- **Separate piece:** "Draw only <the far arm: sleeve and hand>, as one
  complete cut-paper piece: include the portions hidden behind other parts,
  completed as if the other parts were removed. Keep it in exactly the same
  position, size and angle. Same flat colors. Everything else pure white."
- **Redesign:** "Redesign each colored part as one bold, simple, elegant
  cut-paper shape, cut with scissors and a compass. Keep every part in the
  same position and at the same size, the same flat colors and white
  background, so the result can be laid exactly over the original."
- **Key pose:** "Redraw this part map in a different pose: <the passing
  position: legs together, the near leg lifted>. Keep the head and torso at
  exactly the same place and size, every part's size and shape, the same
  colors and framing."
- **In-between:** attach two neighboring poses: "Draw the in-between pose
  exactly halfway between the first and the second."
- **Mask:** "Make a segmentation mask: <the characters> solid pure black,
  everything else pure white. Keep the exact framing."

Write restraint into every request that draws: the style's traits, how
many inks, flat shapes, how much pattern, how much empty space, what to
leave out. Left open, the image model fills every gap with texture, detail
and decoration, and the image looks generated. Edit the image you have
rather than asking for a new one, so each change is small and checkable.

One way to reach an image model from a checkout is Codex:
`codex exec --skip-git-repo-check -C <dir> "<request naming the output file>" -i input.png < /dev/null`.
Put the request before any `-i` (one `-i` per input image). Codex's agent
rewrites the request before its image tool sees it and may add its own
choices (a palette, arrows, a moved label); its session record
(`~/.codex/sessions/`) holds the prompt the image tool got. Read it when a
result surprises you.

## Reading a part map

`dapple partmap <image> <map> --labels <labels.json> [--out dir] [--tolerance n] [--min-area n]`
reads a part map. The output defaults to `<map>-parts` beside the map.
`--tolerance` defaults to 60 and must be positive. `--min-area` defaults
to 40 pixels and may be zero. The labels file names each part's label color and,
optionally, its parent: `{ "body": { "color": "#0000FF" }, "arm": { "color": "#FF0000", "parent": "body" } }`.
It writes `piece-<id>.png` (the image's pixels inside the part, cropped to
its box) and `partmap-data.ts`. Copy the PNGs beside the figure and the
module there as `partmap-data-tea.ts`. Import it from `"./partmap-data-tea.js"`
to satisfy the figure import rule. The module gives each part's
outline as path commands in source pixels (holes included), its median
color in the image, its box and area, and, when there are two parts or
more and every part but one names a parent, `RIG`: each part's pivot is
the middle of the pixels where it touches its parent (within two pixels), and
its `width` is the length of that band, the limb's width at the joint (0 for
the root): size a round tab drawn at the pivot by it, so turning the piece
never opens a gap. It stops on
images of different sizes, a label color within twice the tolerance of
another (or of white), a label with no pixels, or a named parent the part
does not touch. It prints each part's pixels, pieces and holes, and the
map-to-image overlap.

For shapes from a redesign with colors from the original, run `dapple partmap`
twice: the redesign with its own map for the shapes, the original with the
original map for the colors, and match the parts by id.

## Posing the pieces

To pose the pieces, `poseRig(RIG, { angles, offset })` (from `/geometry`)
takes angles in degrees and returns the pieces in order, each with a matrix; draw each piece
inside `d.group({ matrix })`, its outline as is or its image at its box
corner:
```ts
const posed = poseRig(RIG, { angles: { fUpper: -30 * Math.sin(t), braid: 15 * Math.sin(t - 0.6) } });
d.group({ translate: [x, y], scale: 0.42 }, posed.map(({ piece, matrix }) => d.group({ matrix }, [
  d.use(d.image(piece.id), PARTS[piece.id].box.x, PARTS[piece.id].box.y),
])))
```
The images are the `piece-<id>.png` files, imported and declared under
their part ids. A piece that turns on its parent opens a gap at the joint:
draw a round tab (a circle at `piece.pivot`, in the piece's color) with it.
`blendPose(a, b, t)` blends two poses. Draw order is the rig's order unless
the figure sorts it.
