---
title: "canvas-loop: tools for drawing from image-model references"
status: implemented
workstream: canvas-brushes
issues:
  - ../../../issues/closed/features/2026-12-06-canvas-loop-ink-curve-fitter.md
---
# canvas-loop: tools for drawing from image-model references

The canvas-brushes experiments (`research/canvas-loop-anime-figure/`) found one reliable way for an agent to put familiar figures into a canvas-loop sketch: an image model draws the subject and a color-coded part map of it, and code reads the map, cuts the pieces, measures the joints, and poses them. The experiments did that reading with throwaway Python scripts (`regions.py`, `extract.py`, `rig.py`) and hit the same bugs more than once. This plan puts it into canvas-loop: a `cli partmap` command that reads a part map into pieces (and, when the labels file names each part's parent, a rig), a pure curve fitter and pure pose helpers in `/geometry`, and a topic doc on the whole method, prompts included.

**Issues addressed:** `issues/closed/features/2026-12-06-canvas-loop-ink-curve-fitter.md` (the curve fitter). Searched the queue for "part map", "rig", "puppet", "reference", "image model", "trace": no other match.

## Design

No design section: canvas-loop authoring tools and docs; nothing a person using a box meets.

## Smallest fix and budget

Smallest fix: the curve fitter alone (the filed issue). The developer asked for more: "a little bit of tooling around this whole shape design thing, along with instructions about how to use it ... like the part map reader", the curve fitter, and the rig and pose helpers if they are general animation tools, not specific to shadow puppets.

Tracks: (A) `fitCurve` in `/geometry`; (B) `poseRig` and `blendPose` in `/geometry` (no new export: a new subpath would touch the helper registry `canvas-loop/src/core/helper-modules.ts:8` and every reader of it); (C) `cli partmap`; (D) facts and produced docs, the new topic registered as dev-only. Estimate: source about 750 lines (A 140, B 70, C 500, CLI glue 30), tests about 300, authored docs (facts YAML) about 180, produced docs about 220. No existing type or signature changes; the CLI gains one command.

## Stated preferences this plan trades against

- Developer, 2026-12-06: "I'm using Codex because that's frankly the free way to do it ... I'm not saying we should necessarily redo Codex exec ... maybe the prompting is just something we document." So no image-model client in canvas-loop: the doc gives prompts and the `codex exec` recipe, and the tools start from images already on disk.
- Developer: the rig and pose helpers are welcome "if they're just [not] really specific to shadow puppets". So the rig is a general parent tree of pieces with pivots; pins, tabs and silhouettes stay in the sketch.
- `AGENTS.md`: "Write code in TypeScript." The experiments' Python (numpy, scipy, scikit-image) is ported; no Python dependency enters canvas-loop.
- canvas-loop precedent: pure helper modules are importable as values (`docs/helpers.md`); headless commands live in `src/headless/` behind `cli` (the `cli sheet` plan, `beebox/docs/implemented-plans/canvas-loop-sheet-lossy-docs.md`).

## What already exists

- PNG decode and encode for headless commands: `@napi-rs/canvas` `loadImage`, `Canvas` (`canvas-loop/src/headless/animation/sheet.ts:9`). Reuse.
- CLI dispatch for image commands: `imageCommand` (`canvas-loop/src/headless/cli/main.ts:151`). Extend with `partmap`.
- Pure geometry exports: `canvas-loop/src/exports/geometry.ts:4` (`wobble`, `ring`, `twoBone`, ...). Add `fitCurve` there.
- `PathCommand` (`canvas-loop/src/core/paint.ts:176`): the fitter returns it, so `v.path(fitCurve(...))` works.
- The fitter to port: `scratch/anime3d/fit.ts` in this worktree (copied to `~/src/workstream-exhibits/canvas-brushes/anime-figure-test/code/anime3d/fit.ts`): corner split plus Schneider fitting, 94 lines, no dependencies.
- The part-map logic to port: `~/src/workstream-exhibits/canvas-brushes/anime-figure-test/code/pipeline/puppets/rig.py`, `scratch/harper/subj/regions.py`, `scratch/harper/subj/walk/extract.py` (copied to the same exhibit `code/pipeline/`).
- The pose blending to port: rotation and position kept separate from change of shape, `scratch/harper/subj/walk/walk3-tea.ts`. Only the rigid part (angles) goes into `blendPose`; outline morphing stays in sketches.

## Prior art (external)

- Schneider, "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems (1990): the curve fitter. Adopted (modelled on); acknowledgement in the landing commit.
- Forward kinematics over a parent tree is standard; no library is needed for a dozen pieces. Evaluated only.
- Contour tracing: the Moore-neighbor boundary trace is standard. Adopted (textbook algorithm; no acknowledgement needed).

## Ontology

- **Part map:** an image the same size as the reference in which each part is one flat label color on a white background.
- **Labels file:** JSON `{ "<part id>": { "color": "#rrggbb", "parent"?: "<part id>" } }`.
- **Piece:** one part's pixels: a PNG cutout of the reference inside the part, its outline, its median color, its box.
- **Rig:** `{ id, parent, pivot: [x, y] }[]`, parents before children; the pivot is where the piece turns on its parent, in source pixels. Written only when the labels file names a parent for every part but one.
- **Pose:** `{ angles: Record<pieceId, radians>, offset?: [dx, dy] }`. Each angle is relative to the parent; the root turns about its own pivot and then moves by `offset`. An empty pose leaves every piece where the source has it.
- **Transform contract:** `poseRig` returns, per piece, a matrix from source pixels to posed source pixels, in the `[a, b, c, d, e, f]` form `v.at({ matrix })` takes (`canvas-loop/src/core/paint.ts:159`). A sketch draws a piece's outline path as is, or its cutout image placed at the piece's box corner, inside `v.at({ matrix })`, and scales or moves the whole figure outside it. Draw order stays in the sketch.

## Tracks / scope

**A. `fitCurve(points, { closed?, tolerance?, reach?, cornerAngle? }): PathCommand[]`** in `src/core/fit-curve.ts`, exported from `/geometry`. Splits at real corners (turn over `reach` pixels above `cornerAngle`), fits each run with the fewest cubics within `tolerance`. Defaults from the experiments: tolerance 2.5, reach 14, cornerAngle 0.9.

**B. `poseRig(rig, pose)`** returns the rig's pieces in order, each with its matrix (`{ piece, matrix }[]`), per the transform contract (an ordered list, so a lookup never comes back undefined and the rig's order is the default draw order); **`blendPose(a, b, t)`** interpolates angles by the shorter way round and offsets linearly. Pure; no View. Key-pose curves (Catmull-Rom through several poses) stay in sketches.

**C. `cli partmap <image> <map> --labels <file> [--out dir] [--tolerance n] [--min-area n]`**, pixel work under `src/headless/`, dispatch thin. Rules: the two images must have the same size, or it stops. Distance is Euclidean in 8-bit RGB. Each map pixel goes to the nearest of the labels and white; a pixel farther than `--tolerance` (default 60) from all of them is unknown. The labels file is refused when two of its colors, white included, are closer than twice the tolerance. Unknown pixels next to a part (anti-aliased seams) join the nearest part they touch; the rest are counted and reported. Every component of a part larger than `--min-area` (default 40 px) is kept, with its holes; smaller ones go to the part they touch most. A label with no pixels is an error. Outlines are traced as closed loops (marching squares), outer loops clockwise and holes counter-clockwise, so a nonzero fill matches the cutout, then smoothed with `fitCurve`. Writes `piece-<id>.png` (the image's pixels inside the part, transparent elsewhere) and `partmap-data.ts` (a typed module a sketch may import: per part its outline path commands in source pixels, median color from the image, box and area; and the rig when the labels file names parents, each pivot at the middle of the boundary the part shares with its parent). Prints per label its pixel count, components, holes and pivot, the unknown-pixel count, and the overlap between the map's silhouette and the image's (background sampled from the corners), warning under 0.9.

**D. Facts and docs**: a facts file `references.yaml` (topic "Drawing from image-model references": the method; prompts for silhouette, part map, separate layers, mask, redesign, key pose and in-between, each with a same-framing line and explicit restraint; the `codex exec` recipe used in these runs, prompt before `-i`, and that in the recorded runs Codex rewrote the prompt before calling its image tool; checking each step with a blended overlay; `cli partmap`, including the two-pass redesign (shapes from the redesign and its map, colors from the original image and map, matched by part id); `poseRig`; when to draw by hand). New facts in `helpers.yaml` for `fitCurve`, `poseRig`, `blendPose`. Produce `docs/references.md`, update `docs/helpers.md` and `docs/start.md` per `facts/PRODUCE.md`, with its fidelity pass. Register `references` in `CANVAS_LOOP_TOPICS` and in `DEV_ONLY_TOPICS` (`beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:25,37`): it needs a checkout's CLI and an image model, which a box does not have; the pure helpers stay in `helpers.md` for boxes.

## Could this be simpler?

The simplest version is the curve fitter plus a doc that points at the scratch scripts. That leaves the next agent re-porting Python with the bugs the experiments hit (a label tolerance wider than the gap between label colors, stray pixels, wrong winding of cut-out holes). `cli partmap` buys one tested path, and it is useful for stills with no rig at all. Cut from an earlier draft after review: guessing a parent tree from which parts touch, a guessed root, box-center fallback pivots, and a key-pose curve helper. `poseRig` and `blendPose` are the smallest general piece (forward kinematics and angle blending); pins, tabs and silhouettes stay in sketches.

## Subplans

None.

## Failure modes

- A labels file with near colors silently merges parts: refused up front (C).
- A map that does not line up with the reference cuts pieces out of the wrong pixels: the printed overlap makes it visible; below 0.9 the command warns.
- A part whose named parent it does not touch gets no pivot: an error naming both parts.
- Two labels swapped in the map leave the silhouette overlap unchanged; only the per-label report and a look at the pieces catch it. The doc says to look.
- Anti-aliased label edges: unknown seam pixels join the part they touch; tested.
- A part in several pieces (a limb seen on both sides of another) or with a hole (a ring): kept, with the cutout and the filled outline agreeing; tested.
- `fitCurve` on degenerate input (fewer than 3 points, all points equal, repeated points): repeated points are removed first; it returns a straight segment or no commands, never NaN; tested, with uneven spacing, a closed shape with exactly one corner, and a smooth closed seam.

## Agent-flow / user-flow edge cases

- An agent passes the image model's map with colors that drifted from pure: nearest-color assignment absorbs drift up to the tolerance (the hair case in the walk layers).
- An agent wants pieces from a redesign but colors from the photo: two runs, the redesign image with its map for shapes and the photo with the original map for colors, matched by part id (running the photo against the redesign's map would sample background where the shapes changed).
- An agent animates with key poses from separate drawings: the rig from one map, angles per key measured by the agent, `blendPose` between neighbors.

## NOT in scope

- An image-model client or any API key handling (developer: Codex is the free route).
- Outline morphing between drawings, occlusion completion, two-bone limb solving: they stay in sketches; the doc describes them.
- Raster tracing of a whole picture into many shapes (`vtracer`-style): not a canvas-loop tool.
- Browser-side use of `cli partmap` (it is headless only).

## Open design questions

None.

## Knowledge audits

Not done at landing: the canvas-loop dev knowledge audit entry was not written or run. It would be one entry: asked to put a generated character into a sketch and pose it, does an agent find `docs/references.md`, `cli partmap` and `/rig`? Run with `pnpm knowledge-audit run --dev --filter <id>` after the docs are produced.

## What will hold this after it ships

Unit tests for `fitCurve` (above cases), `poseRig` (a rotated parent with an offset child; an empty pose is the identity), `blendPose` (the short way round), and partmap (synthetic maps: a two-part figure with a known joint, a ring, a disconnected label, anti-aliased seams, a refused palette, a size mismatch); the facts tests and the box-docs topic test; the knowledge audit entry (not written). The worked example in the doc was checked by rendering a scratch sketch; no example is committed.

## Implementation order

A, B, C (each with tests), then D, then the knowledge audit entry, then cross-model review of the diff.

## Rollout shape

Merged with the rest of the canvas-brushes branch when the developer asks to land.
