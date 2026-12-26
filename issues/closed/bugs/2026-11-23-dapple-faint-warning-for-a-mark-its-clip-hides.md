---
title: "dapple: the faint-mark warning fires for a mark that a clip hides completely, and its advice does not fit"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — faint-mark position fix, Thimble Quay repaint
resolution: implemented
---

**Closed (implemented, 2026-12-26):** A mark its clip hides no longer gets the too-faint warning. One case remains: a clip on an enclosing isolated group. The warning is for developers only. Fixed in ianb/dapple; this repository's copy is at 0c7d0fddac71.

The Thimble Quay repaint (`scratch/oil-scene/paint/`, gitignored in the canvas-brushes worktree) warns on frame 0:

`faint mark (line in picture "hills", centered at (900,246) in the picture's coordinates): its paint, brush and paper grain reach only 0% opacity …` at `town-tea.ts:121`.

The mark is one acrylic dab of the windmill tower. `painted()` in `town-tea.ts` keeps a dab when its center, or a point 2 courses away from it, is inside the face, and then draws all dabs in `v.clip(outline, …)`. This dab is just outside the tower's right edge, so the clip hides all of it. With the clip removed, the warning does not appear. The paint brushes are not at fault: the peak readback (`dapple/src/gpu/peaks.ts`) includes the clip's coverage, and nothing of the dab shows.

The measurement is correct. The message is not useful: it tells the agent to raise the paint's alpha or the brush's opacity, but the cause is the sketch's clip. A sketch that clips loose dabs to a face (the method that `dapple/docs/brush-strokes.md` now recommends for buildings) will often have a few such dabs.

Options, not decided:

- Measure each clipped mark twice (with and without its clip) and leave out a mark that has ink only outside its clip, as group and placement opacity are left out.
- Keep the warning, and add "or a clip hides it" when the mark's item has a clip (`Item.clip` in `dapple/src/gpu/jobs.ts`).
- Leave it. The warning now gives the mark's position, so the agent can see that it is outside the face.

**2026-12-26.** Reproduced on the pinned copy, which equals upstream `main` (`9043d74`): an acrylic line just outside a `d.clip` outline, but near enough to its bounds, warns `peak opacity 0%`. The wording has changed since filing (`src/headless/scene/faint.ts:105`): it still advises raising paint alpha or brush opacity, does not mention the clip, and offers `gesture: { faint: true }` for intentional texture.
