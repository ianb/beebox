# Four models on drawing tasks

Dated snapshot, 2026-12-06. Opus 5.5, Fable 5.2 (Claude Code, `claude -p`), Sol 6.2 and Astra 6.2 (`codex exec`) on the same tasks, one or two runs each, so these are impressions. Harness, prompts and outputs: `~/src/workstream-exhibits/canvas-brushes/anime-figure-test/code/pipeline/modeltest/`. Exhibits: `four-models-reading-a-duck-photo`, `four-models-draw-a-heron`, `sol-and-astra-animate-the-walking-woman`, `sol-and-astra-walk-again-from-drawings`.

## Perception (looking only, no code; Codex logs confirm none ran)

| Test (mallard photo, 1536 × 1024) | Opus | Fable | Sol | Astra |
|---|---|---|---|---|
| Eight landmarks, mean error | 5.9–9.1 px | 6.0 px | 4.3–4.9 px | 4.7–5.0 px |
| Six ellipses blocking in the bird, overlap with its silhouette | 0.863–0.881 | 0.830–0.880 | 0.894–0.908 | 0.905–0.907 |

All four read the photo well. For comparison, ellipses computed from a part mask and refined by search reached 0.879. The GPT models were slightly more precise and more consistent between runs.

## A heron in a mid-century cut-paper style (open brief, image model available)

- **Opus and Fable** followed the part-map pipeline: photo, part map, cut-paper redesign, trace. Both replaced muddy sampled inks with a designed palette and removed the white underlayer (it read as an outline). Opus's print has a notch where the face meets the bill and an off-center panel.
- **Sol and Astra** never called the image model. Each drew the heron directly as Bézier shapes (171 and 92 lines) and revised once or twice.
- The developer judged Opus and Fable best (Opus with the most style), Sol behind them, Astra with good parts and no clear win.

## The walking woman

- **First attempt (Sol, Astra), method notes offered:** both drew the figure directly and wrote a foot-driven gait (heel-to-toe roll, planted foot locked to the pavement, checked numerically). Developer: Sol had the best animation of all attempts; Astra's posture was wrong and mechanical; the traced, image-model version had much more style.
- **Second attempt, image-model drawings required:** both made eight drawn poses and traced them, keeping their foot-locked gait. Developer: Astra improved a great deal (dynamic, a good head, not a "simplified AI mechanical illustration"); Sol got slightly worse.
- Both reported the same gains from the drawings (specific silhouettes, small asymmetries they would not have written) and the same difficulties (occluded parts, in-betweens that disagree). Sol proposed separate garment layers, which a later test confirmed ([drawing from references](drawing-from-references.md)).

## Takeaways

1. **Sol and Astra draw well directly** and default to it, even when an image model is offered. The Claude models need the image model for familiar subjects and get their style from it.
2. **Style and motion are separate skills.** Direct procedural drawing gave the most exact motion; traced drawings gave the most style. Combining them helped Astra and did not help Sol.
3. **Require the method explicitly** when comparing models: offered as an option, it was skipped.
4. **Point perception is not the bottleneck** for any of the four; construction without checking is.

## Dispositions

| Item | Disposition |
|---|---|
| Delegating illustration work to Sol or Astra for direct vector drawing | Investigate on more subjects before relying on it |
| Requiring the image-model route for Claude-driven figure work | Adopt |
| A repeat with Astra and the separate-layer method | Later |
