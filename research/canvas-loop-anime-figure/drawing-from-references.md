# Drawing familiar things with an image model as reference

Dated snapshot, 2026-12-06. Follows the anime-figure notes ([README](README.md)). An agent (Opus 5.5) drew familiar subjects in canvas-loop with an image model in the loop: a mallard, a red fox, a walking woman, and a walk cycle. The developer judged each round. These are approaches, not shipped code.

Pictures: exhibits under `~/src/workstream-exhibits/canvas-brushes/`, in order: `swiss-poster-the-water-cycle`, `water-cycle-mid-century-screen-print`, `mallards-built-from-arcs`, `mallards-built-from-ellipses`, `checking-the-duck-against-its-reference`, `asking-the-image-model-for-workable-references`, `ducks-from-measured-parts`, `the-cut-paper-pipeline-on-a-fox-and-a-person`, `walk-cycle-from-image-model-keyframes`, `walk-from-separate-layers`. Scripts, prompts and sketches: `anime-figure-test/code/pipeline/` (copied from the worktree's gitignored `scratch/`).

## Styles before the pipeline

- **Swiss poster** (the water cycle as arcs whose thickness is the yearly flow, with a morph to a second view of water stores): worked on the first rounds. Graphic design has rules the agent can measure (grid, type scale, two inks, alignment), so critique converged.
- **Mid-century nature poster** (after Charley Harper): the first attempt read as generic retro flat art. The developer: Harper relies on color, pattern and good defining shapes. Freehand shapes (a heron, a mallard) stayed naive.
- **Shapes from circles and tangent lines** (`harper/arcs.ts`), then from tilted ellipses (`harper/ovals.ts`): a working tool for outlines made of true arcs, hollows and corners. The mallards built with it were stiff. Coordinates the agent wrote down from a photo produced a distorted bird.

## The pipeline that worked

1. **Generate a reference photo** in a clear side view on a plain background.
2. **Have the image model edit it into a color-coded part map:** each part one flat pure color, white background, same framing. Check the map against the photo by blending them. Overlap with the photo's silhouette was 0.95–0.97.
3. **Have the image model redesign the part map** as bold cut-paper shapes in the same places (for a still), or **redraw it in other poses** (for animation). A redesign overlapped its map 0.96.
4. **Read each region with code:** assign each pixel to the nearest label color (the model's colors drift; a fixed tolerance lost most of the hair once, and a tolerance wider than the gap between label colors merged parts); keep the largest component; fill holes; outline with `find_contours`; smooth with the corner-split curve fitter.
5. **Render** with inks sampled from the photo inside each part (or a designed palette near them), and the screen-print shader.

Results: a cut-paper mallard, fox and walking woman that read immediately and keep real proportions (`subj/print-tea.ts`).

## Animation

- **Keyframes:** the image model edited the part map (near and far limbs as separate parts) into passing, opposite-stride and passing poses. Then, given each pair of neighboring poses as two input images, it drew the in-between. Eight drawn poses in all. Some in-betweens lean toward one neighbor.
- **Morph:** each part's outline is resampled to the same number of points and matched pose to pose (best cyclic shift). Each part's motion is split into position and rotation (a best rigid fit) and the remaining change of shape; each is interpolated separately along a Catmull-Rom curve through the cycle. Plain point blending made swinging limbs shrink.
- **Physics in code:** each frame the lowest shoe sits on the ground line, and the ground moves exactly as the standing foot moves from frame to frame. The keyframes drift in height and stride, so they set what changes, and code sets where things are.
- **Occlusion:** an outline taken from a pose has a notch wherever another part covered it, and the notch moves. First fix: add the pixels of parts in front of a part that fall inside its convex hull. Better fix: have the image model draw each pose as separate layers (far arm, far leg, near leg, body, near arm) with every part whole, hidden portions included. Stacked back to front, the layers reproduced the part map at 0.88–0.99 per part.
- **A rig for comparison:** a two-bone leg (hip placed by proportion, ankle measured, knee solved) fixed every glitch and was judged mechanical. Drawn poses carried the life.

## What we learned

1. **Borrow imagination; keep control in code.** The image model supplies familiar form, design and poses. Code supplies measurement, consistency, physics and timing.
2. **Talk to the image model in a format code reads,** in small constrained edits, and check each result against the step before (blend, overlap score). Asking for a whole new picture moved the subject (overlap 0.71).
3. **Check construction against the reference.** Reading positions was not the weakness: four models read landmarks within a few pixels ([model comparison](model-comparison.md)). The distorted mallard came from building shapes from estimated numbers in a private frame, never overlaid on the photo.
4. **Fitting gives accuracy, not good shapes.** Ellipses fitted to an outline went needle-thin; ellipses fitted to each part's pixels left gaps between parts. Good shapes came from a design source (the image model's redesign) and from rules such as shared curves and snapped angles.
5. **Drawn poses carry the life; code enforces the rules.** More drawn poses beat a cleverer rig. Feet and pacing belong in code, where they can be exact.
6. **Geometric critique converges; taste critique needs an outside design source,** as in the anime notes.
7. **Describe only what has been looked at.** The agent twice reported things it had not checked (a "measured" duck, a bug it had not looked at).

## Dispositions

| Item | Disposition |
|---|---|
| Part-map pipeline (photo, map, redesign or poses, trace) | Adapt for illustrated and animated figures; keep as a procedure, not a library, until a second subject type uses it |
| Separate-layer drawings for articulated figures | Adopt when a figure must move or have parts swapped |
| Rigid-plus-shape morph, ground locked to the standing foot | Adopt for drawn-keyframe animation |
| Two-bone rig driving traced limbs | Reject as the main method; use only for exact contact |
| Circle and ellipse outline toolkits | Keep as reference; useful for designed outlines, not for matching a reference |
| Shape-fitting to an outline by search | Reject |
