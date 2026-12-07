# Drawing figures in canvas-loop: experiment notes

| Note | Subject | Status |
|---|---|---|
| This page | An anime figure from a 3D model: body, joints, line fitting, hair, faces | Complete |
| [drawing-from-references.md](drawing-from-references.md) | Familiar subjects with an image model in the loop: part maps, cut-paper redesigns, keyframes, in-betweens, separate layers, walk cycle | Complete |
| [model-comparison.md](model-comparison.md) | Opus, Fable, Sol and Astra on perception, a heron print and a walk cycle | Complete |
| [static-illustration-from-a-diagram.md](static-illustration-from-a-diagram.md) | A static poster four ways: hand-drawn with traced figures, a sketch plus a guided request, less guided requests; why under-instructed results look generated | Complete |

## An anime figure from a 3D model

Dated snapshot, 2026-12-06. An agent tried to draw an anime-style figure in canvas-loop with a 3D model as its reference, through many rounds of feedback from the developer. The body and hair reached a usable result. The face did not.

Pictures from every round: the "Drawing-style tests" exhibit, `~/src/workstream-exhibits/canvas-brushes/anime-figure-test/`. The three.js pages that posed models and read back depth and part maps: `~/src/workstream-exhibits/canvas-brushes/three-js-illustration-test/`. The code is copied to `anime-figure-test/code/` (it was in the worktree's gitignored `scratch/`).

### What was built

- **Body.** A signed-distance body raymarched on the CPU in Node (`code/anime3d/build-body.ts`). Each limb is a swept elliptical cross-section with designed profiles for side width, depth and offset along its length. Joints blend on the outside of a bend and crease on the inside. The pose comes from three.js's Xbot skeleton. The render gives a part map, depth and tone, which the sketch (`code/anime3d/body-tea.ts`) traces into outlines and inks.
- **Line fitting.** `code/anime3d/fit.ts`: split a traced contour at its real corners, then fit each stretch between corners with as few cubic curves as stay within a tolerance (Schneider, Graphics Gems 1990).
- **Hair.** Two methods. Method B was preferred: clumps drawn in 2D along guides projected from 3D, roots tapered to a point at the part, the clumps unioned into one shape (`code/anime3d/hair2d-tea.ts`).
- **Face.** Several attempts. The best placed anime features on three.js's face-capture scan (`facecap.glb`, 52 ARKit blendshapes) and drove expressions from the blendshapes (`code/face/expressions-tea.ts`).
- **Generated references.** An image model made a head turnaround, redrew the agent's faces, and made a clean face that was traced back into canvas-loop (`code/trace/`).

### What we learned

1. **The line counts more than the model.** The largest single gain came from the line fitter. Contours traced from a render carry every small bump. Fitting few curves between real corners removes the bumps and gives the long sweeps an illustrator draws. Model changes alone did not fix bulging knees; the fitter did.
2. **Model the simplified form.** Anatomical models (Xbot, Bridgman-style construction) read as insect-like or exoskeletal. Profiled limbs with one designed curve per side, a single waist-to-thigh curve, and no visible joints read as anime.
3. **Draw small parts; do not model them.** Hands work as one silhouette with the fingers implied: an outline round every finger adds lines in the wrong places. Hair works as 2D shapes placed by 3D guides.
4. **Geometric critique converges; taste critique does not.** "The knee bulges" or "make the hip one curve" each led to a fix. "Naive" or "lifeless" on faces did not, and fixes often went backward.
5. **Faces are the limit.** The scan gives good placement and expressions. The agent's own feature designs stayed naive. A traced generated face rendered well in canvas-loop with both copied ink shapes and brushed centerline strokes, so the renderer is not the cause.
6. **An image model is a useful critic.** Asked to clean up the agent's face while keeping its structure, it changed mainly the eyes: a larger round iris, crisp highlights, one dark lid line. That located the weakest part.
7. **Tracing a generated image is not a drawing method.** The trace is unlabeled flat shapes at one angle and one expression. Live2D-style puppeting needs art drawn in separate layers, which a trace does not give.

### Dispositions

| Item | Disposition |
|---|---|
| Contour-to-ink-curve fitter as a canvas-loop helper | Later: [canvas-loop-ink-curve-fitter](../../issues/closed/features/2026-12-06-canvas-loop-ink-curve-fitter.md) |
| SDF body and hair code | Keep as reference only; specific to this experiment |
| Anime faces by the agent | Reject for now; revisit only by copying a designed face's proportions onto the scan |
| Tracing generated images | Reject |
