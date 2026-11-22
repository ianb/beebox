---
title: "Head-to-head: agents build the same pieces in canvas-loop and in other animation libraries"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: human
discovered-in: worktree-canvas-brushes — after agents built seven demos modeled on Motion, Revideo and anime.js examples in canvas-loop
resolution: implemented
---

**Closed (implemented, 2026-11-22):** Run 2026-11-22: 20 builds in canvas-loop, D3, p5.js and PixiJS; report in research/canvas-loop-head-to-head/README.md; canvas-loop gaps filed as six issues.

The boxholder (2026-11-21): "take a couple of these open source libraries, and have agents do tests making the same kind of thing with them and canvas-loop, and compare the speed, effectiveness, and quality of the result."

**Libraries.** Pick two or three from the research in `research/canvas-loop-animation/` (README and the per-library notes): for example Motion (`motion` JS, the free parts), anime.js v4, and Motion Canvas or Revideo for timed sequences. Licenses must allow the test; the code stays in scratch, not the repo.

**Pieces.** Reuse briefs from the 2026-11-21 demo round (`scratch/demo-briefs/common.md` plus each demo's brief: spring-follow tiles, card stack, gallery detail, depth gallery, stars celebration, watercolor diorama, easing showcase). Pick three or four that each library is meant for and one it is not.

**Method.** Same model, same brief, same time or turn budget, one fresh agent per library and piece, each told to iterate on what it sees (renders or screenshots). Record per run:
- **Speed of authoring:** wall time, turns, tokens, and how many render-check-fix rounds it took.
- **Effectiveness:** did it finish; which requirements it met; what it had to write by hand that the library lacked (the canvas-loop runs already produced such a gap list).
- **Runtime performance:** frame time in Chrome at 2× under the same scripted interaction; canvas-loop also with `cli run --timing --ratio 2`.
- **Quality of the result:** a blind side-by-side review (human and a cross-model judge) of recordings of each piece.

**Output.** A report in `research/` with the table and the recordings, and issues for canvas-loop gaps it exposes. Needs a decision on the libraries and pieces before starting, and a budget (it spends model time on several parallel agents).
