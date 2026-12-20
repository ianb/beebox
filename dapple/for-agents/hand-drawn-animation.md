# Animate a drawing from paper

Use this when the person supplies a scan, a photo of a drawing, or separate
hand-drawn poses. Start with the original on screen. A cutout may be all
you need. Try moving a hinge, rocking a body around its feet or moving a
prop along a path before asking for a redraw. Reserve generated poses for
changes in the drawing itself, such as a folded wing opening.

Dapple ships its own copy of the drawing tools adapted from Rumpus.
Use the launcher beside this guide. Run from a writable work directory.
The commands write under its out folder. A finished
Dapple figure only needs the selected PNGs. Keep the original untouched,
work at source resolution, and keep raw photos and rejected poses out of
the published figure. Inspect and crop unrelated surroundings before
sending a drawing for an authorized image edit.

## 1. Separate the drawing from the paper

Run these commands in one shell, substituting an absolute path to a PNG.
Use a fresh name for each experiment. The second command needs no model.

```sh
# From the Dapple root. In Codapple use the absolute art.mjs path
# supplied in the figure instructions. In an installed project use
# node_modules/@ianb/dapple/for-agents/art.mjs.
art="$PWD/for-agents/art.mjs"
src=/absolute/path/to/drawing.png
take="drawing-$(date +%Y%m%d-%H%M%S)"
node "$art" frames "$take-still" "$src" --fixed
```

Inspect `out/frames/<take>-still/frame-0.png` on dark and light backgrounds.
The tool clears paper connected to the edges, softens the boundary, removes
isolated specks and crops. Check pencil tips, detached dots and pale paint.
Try `--holes` in a separate pass for trapped paper between limbs. It can
also erase white eyes. Skip paper removal for a painted background.

## 2. Claude Code can delegate a pose to Codex

When generation is requested and delegation is allowed, Claude can run
**one** `node "$art" pose` command below, wait for completion and inspect the
actual PNG before requesting another. This launches the local Codex CLI
with attached images and a temporary working directory. It needs
`~/.local/bin/codex` or `codex` on PATH, a signed-in session and image editing capability.
The wrapper is specific to Codex. Antigravity support is unverified.

```sh
mkdir -p "out/poses/$take"
a="out/poses/$take/a.png"
b="out/poses/$take/b.png"
mid="out/poses/$take/mid.png"
node "$art" pose "$src" "Walking right, foot on the LEFT of the picture raised, other foot planted" --out "$a"
# After inspecting A, ask for a concrete change from that pose.
node "$art" pose "$a" "Swap the feet. Plant the foot on the LEFT of the picture and lift the other foot" --out "$b"
node "$art" pose --between "$a" "$b" "Feet passing under the body" --ref "$src" --out "$mid"
```

For a wing beat, add `--flying` to the pose commands. The wrapper asks for
a fixed body instead of a ground line. It puts transparent inputs back
on paper and expects a paper-backed result. Apply cutout **after** editing.
The original supplied via `--ref` on an in-between helps limit drift in
line quality. Check for invented features, swapped sides, cleaned-up lines
and changed proportions. Keep the strongest drawings even if that means
fewer frames.

If the wrapper is unavailable, an agent with an image editor can use the
same brief directly. Attach the drawing, request a single changed pose,
preserve the line, colors, proportions, canvas, paper and ground line,
and inspect the returned image. Without generation, use the original or
the person's additional drawings and continue with placement and timing.

## 3. Align the frames and inspect the motion

```sh
node "$art" frames "$take" "$a" "$mid" "$b" --label "A,Passing,B" --seq "Keys=0,2"
```

Open `out/frames/<take>/index.html`. Compare the keys with all frames and
overlay them using onion skin. Default registration adjusts for ink area,
horizontal center of mass and ground line. Use it for separately drawn
standing poses of similar area. A spreading wing or an opening umbrella
adds ink and can make the automatic fit shrink the whole character.
Use `--fixed` on matching canvases when the body already
lines up or a bounce should leave the ground. It preserves relative
placement within one shared crop. Check the loop seam separately. A walk
often needs a different passing pose on the return trip.

If only the body drifts, repair registration. If the foot slides, check
which foot bears weight and align that contact. If the face changes,
revisit the generated key. Avoid masking those failures with more frames.

## 4. Bring just the selected PNGs into Dapple or Codapple

Copy the selected transparent frames next to `figure.ts` under stable names.
In Codapple keep edits inside the current work. See [images](../docs/draw-images.md) and the
[character guide](character-animation.md).

```ts
import rest from "./rest.png";
import lift from "./lift.png";
export const images = { rest, lift };
```

Inside `draw`, use a shared anchor measured on the registered canvas.
Here the pivot is at 50% across and 94% down. Replace it with the actual
foot, hinge or grip. The figure supplies the position and pose from time.

```ts
const pic = d.image(raised ? "lift" : "rest");
return [d.use(pic, x - pic.width * 0.5, y - pic.height * 0.94)];
```

Use the same display scale for every frame. Keep travel, holds, reactions
and interactions in the figure so they stay editable. Check the result
at scene size, including the last-to-first transition. Refresh the manifest
and render with Dapple, or use `codapple render` inside a work.

Importing the selected frames and choosing anchors and durations is
manual. Record anchor fractions on the final canvas. For a leaning figure,
the line from feet to crown gives its natural tilt. Keep a separate pivot
for a swinging or rotating part.
