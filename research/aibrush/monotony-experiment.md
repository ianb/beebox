# Monotony mirror for canvas-loop: an experiment

Dated 2026-11-23. This experiment tests candidate 1 of the [aibrush survey](README.md) (the monotony mirror) as a debug tool for canvas-loop. The detector reads the brushed marks of one recorded frame. It does not read pixels. The code is in `scratch/monotony/` of the `canvas-brushes` worktree, which is gitignored. That directory contains `detect.ts` (the measurements), `report.ts` (the wording), `run.ts` (the runner), `batch.sh`, `sketches/` and `out/`. No tracked file was changed.

## Summary

- On the deliberate contrasts, the detector separates the cases clearly:
  - one recipe everywhere: score 0.86, grid 0.94;
  - a jittered grid of bricks: score 0.92, grid 1.00;
  - pixel painting: 100 % dots;
  - a varied, composed scene: score 0.17, 11 % dots.
- No real piece showed the failures that the detector looks for. The real pieces are 3 examples, the head-to-head character and dusk builds, and 6 larger agent pieces.
  - The highest dot share was 11 %. The dotted sketch was at 100 %.
  - No real piece had a grid verdict.
- In most real pieces, brushed marks are a small part of what is drawn. For example:
  - busy-square: 95 brushed marks and 7,855 plain shapes;
  - thimble-quay: 3,763 brushed marks and 8,470 plain shapes.
  The repetition that the eye sees in those frames is in plain shapes: cobblestones and bubble tree crowns. The mirror does not measure plain shapes.
- Without a size gate, the compact output flagged 3 of 8 real pieces. Each flag was true but showed a small detail: reed and grass lines, flower stems, a fractal motif. A gate requires the flagged marks to cover at least 2 % of the canvas. With the gate, all real pieces print nothing, and all calibration sketches still print their facts.
- Recommendation: do not add a `cli run` summary section. Ship the dotting fact as a quiet `cli run` warning (S). Keep the full mirror as an opt-in `run --mirror` flag (M). Build the flag only after brushed painterly sketches become common.

## How it reads the scene

`run.ts` drives `teaRun`, the same runner that `cli run` uses. It wraps `SceneSurface.prototype.capture` at run time so that it keeps `hitScene()` for each captured frame. The GPU still renders, so the frames on disk are the frames that were measured. Run it through `bin/with-gpu`.

The walk visits these nodes:
- `at` nodes: it composes their matrices;
- `group`, `clip` and `mask` bodies;
- `place` nodes: it translates by `(x, y)` and descends into the picture.

Every `shape` that has `style.brush` and a stroke paint is one mark. The geometry (`rect`, `ellipse`, `arc`, `poly`, `path` with quad and cubic segments) is flattened and transformed to canvas pixels.

Zone: the nearest `name` on an `at`, `group` or `place` node. Without a name, the zone is the innermost picture key. Without a picture, the zone is `(top)`.

Some marks are drawn again at the same place with the same shape and brush: a picture placed over itself, or a cross-fade between two versions of a picture. The walk counts these marks once. In the dusk piece, `land` is placed three times during the cross-fade, which doubled the marks. Before this deduplication, the nearest-neighbour distances were 0, Clark-Evans R was 0, and the regularity numbers were nonsense.

## Features

### Implemented, as in the survey

| Feature | canvas-loop source | Note |
|---|---|---|
| Length, chord angle (0-180°), bend | flattened geometry in canvas px | closed marks use the principal axis for angle |
| Width | `style.weight` × √\|det\| of the matrix | |
| Pressure profile | `gesture.pressure`: preset name, `const v`, or 5 keyframe samples | default `taper` (open) or `even` (closed), as the renderer does |
| Brush identity | all `Brush` fields; named as the nearest preset plus its differing fields | `load` is part of the identity |
| Octave bins, 30° sectors, n_eff, narrowness, score | as in the survey | score = mean narrowness of length, angle, width, pressure, brush |
| Axial circular mean and σ | as in the survey | |
| Dotting: share shorter than 1.5 widths, flagged from 30 % | as in the survey | |
| Colour: exact count, "by eye" OKLab 0.02 bins, n_eff, L p10-p90 on the 0-255 grey scale, chroma | stroke paint; `oklch()` parsed directly, other CSS through a Canvas2D context | gradients use their first stop |
| Regularity: NN σ/mean, Clark-Evans R, orientational order (m = 2, 4, 6), step/neighbour, repeated step, KS uniformity, grid and random scores | mark centres (mid-arc), in scene order | scene order stands in for log order |
| Places: zone × cell, ramps for brush, load, width, length, angle | cell = ⅓ of the long side; at least 12 marks | the survey uses 400 px cells with 30 strokes; canvases here are 420-960 px |
| Cell map PNG | `out/<piece>/monotony-map.png` | the frame tinted per place, with mark centres |

### Added

- **Recipe series.** Groups marks by brush, width octave and pressure. For each recipe with at least 30 marks, it reports the share of marks, the grid cells reached, the length spread and the direction spread. This is the survey's "series" hint, keyed by recipe instead of by object. Picture keys often split one recipe into several zones, for example `sheet-0-6` and `sheet-0-29`.
- **Spatial density.** On a 6-column grid: the σ/mean of mark counts, the share of empty cells, and the busiest cell.
- **Picture copies.** Pictures placed 3 or more times, and their share of the marks.
- **Coverage.** The sum of length × width over the canvas area, for all marks and for each flagged subset.
- **Area-weighted direction.** The share of trace area in the most common 30° sector. This feature was tested and rejected: see below.
- **Plain-shape recipes.** Groups shapes without a brush by call, size octave and paint. This is outside the survey. It was added to test whether the repetition seen in plain-shape pieces can be measured.

### Dropped or approximated

- **Wiping and carried dirt:** canvas-loop has no carried paint. Dropped.
- **Load as a separate feature:** it is folded into brush identity. The place ramp uses it only when every mark in the place is a bristle mark.
- **Share of strokes not from a palette:** canvas-loop has no palette concept. Dropped.
- **Fan and ragged tuft lines:** canvas-loop has no such brushes. Dropped.
- **Point pressure:** only the gesture envelope is recorded. The envelope is used.
- **Per-bristle and per-dab colour jitter (`hueJitter`, `lightJitter`):** this jitter is made in the shader and is not in the scene. The colour counts include only the stroke colour, so they undercount these marks.
- **The sketch line that drew a mark:** `ShapeNode` does not record it. The faint-mark warning gets a line through the renderer's peaks. A product version should name the line of the narrowest recipe. Without that line, a place has only a box and a zone name to point to.
- **Comparison with a sample ("manner"):** canvas-loop sketches seldom have a target. Dropped.

## Calibration

Four sketches are in `scratch/monotony/sketches/`. Each is 600×400.

| Sketch | What it is | Expected | Result |
|---|---|---|---|
| `one-recipe` | 600 bristle strokes, one per 20 px cell, length 30±6, angle 20°±10, weight 10, colour by height | one technique, grid | score 0.86, grid 0.94, 6 of 6 places at 1.00 |
| `dotted` | 1,800 pencil dabs, 3-7 px long and 7 px wide, at random places, coloured by a picture function | dotting, random places | 100 % dots, random 0.99 (R 1.01), score 0.74 |
| `grid-jitter` | 16 rows of 20 brick marks, ±1 px jitter, bristle and chalk on alternate rows | grid even with two brushes | score 0.92, grid 1.00, step repeats 91 % |
| `varied` | sky washes, three hill curves, ink trunk, a clumped crown with three brushes and two sizes, a grass clump, chalk path; named groups | different techniques; primary area visible | score 0.17; crown 0.35; grass zone 0.86 and one place ≥ 0.6 |

The detector separates the deliberate failures from the varied scene on every measure that applies. The `varied` scene shows a limit of the place score. Its grass clump is one recipe by design: 28 pencil lines of similar height, all upright. The place score flags it at 0.86. aibrush's pilots behave the same way: a cobbled pavement scores 0.69-0.80. A place score finds intentional texture as readily as an unintended one-recipe area.

## Per-piece results

Columns:
- `cover`: summed trace area / canvas area (overlaps add up, so the value can exceed 100 %);
- `areaDir`: the share of trace area in the most common 30° sector;
- `lenOct` / `widOct`: effective variants of the length and width octaves;
- `colours`: exact colours / colours by eye;
- `worst`: places ≥ 0.6 / all places;
- `compact`: fact lines without the cover gate → fact lines with it.

| Piece | marks | cover | score | dots | brushes (most common) | angle | areaDir | lenOct | widOct | colours | places | worst | compact |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ex: `brushes-tea` frame 0 | 4 | 14 % | – | 0 % | 1 (bristle) | 172±33 | 77 % at 0° | 1.0 | 1.0 | 4/4 | too few | 0/0 | 0 → 0 |
| ex: `paint-tea` frame 119 | 3 | 10 % | – | 0 % | 1 (bristle) | 26±45 | 47 % at 0° | 1.9 | 1.0 | 3/3 | too few | 0/0 | 0 → 0 |
| ex: `paint-mixing-tea` | 45 | 66 % | 0.73 | 0 % | 4 (pencil+jitter 89 %) | 90±22 | 91 % at 0° | 2.9 | 1.4 | 4/4 | neither | 2/3 | 1 → 1 |
| head-to-head: character, canvas-loop | 0 | | | | no brushed marks (83 plain shapes) | | | | | | | | 0 → 0 |
| head-to-head: dusk, canvas-loop, frame 79 | 82 | 33 % | 0.65 | 0 % | 3 (ink 93 %) | 89±19 | 93 % at 0° | 4.4 | 1.3 | 7/7 | neither | 3/3 | 1 → 0 |
| head-to-head: dusk, frame 0 (day) | 82 | 33 % | 0.65 | 0 % | 3 (ink 93 %) | 89±19 | 93 % at 0° | 4.4 | 1.3 | 7/7 | neither | 3/3 | 1 → 0 |
| piece: busy-square (market) | 95 | 50 % | 0.41 | 0 % | 4 (bristle 37 %) | 26±35 | 96 % at 0° | 3.6 | 3.4 | 18/18 | neither | 0/3 | 0 → 0 |
| piece: fractal-paint, frame 320 | 440 | 122 % | 0.42 | 1 % | 3 (ink 86 %) | 172±52 | 28 % at 30° | 4.1 | 4.6 | 44/38 | neither | 8/11 | 2 → 0 |
| piece: mochi-must-not-fall, frame 299 | 551 | 65 % | 0.19 | 11 % | 17 (ink 64 %) | 98±64 | 88 % at 0° | 4.8 | 4.0 | 37/37 | neither | 0/8 | 0 → 0 |
| piece: pointer-forest, frame 0 | 1,247 | 36 % | 0.48 | 0 % | 2 (ink 88 %) | 95±24 | 90 % at 0° | 4.8 | 3.4 | 223/45 | neither | 21/21 | 3 → 0 |
| piece: thimble-quay, frame 119 | 3,763 | 749 % | 0.26 | 9 % | 16 (ink 44 %) | 4±38 | 94 % at 0° | 5.2 | 5.5 | 144/134 | neither | 0/20 | 0 → 0 |
| piece: watercolour-diorama, frame 119 | 102 | 170 % | 0.14 | 0 % | 21 (bristle 22 %) | 2±27 | 94 % at 0° | 7.7 | 5.7 | 24/24 | neither | 0/3 | 0 → 0 |
| sketch: one-recipe | 600 | 75 % | 0.86 | 0 % | 1 (bristle) | 20±6 | 73 % at 30° | 1.9 | 1.0 | 62/15 | grid 0.94 | 6/6 | 2 → 2 |
| sketch: dotted | 1,800 | 26 % | 0.74 | 100 % | 1 (pencil) | 145±82 | 18 % at 120° | 1.8 | 1.0 | 194/31 | random 0.99 | 6/6 | 2 → 2 |
| sketch: grid-jitter | 320 | 35 % | 0.92 | 0 % | 2 (bristle 50 %) | 0±0 | 100 % at 0° | 1.0 | 1.0 | 60/8 | grid 1.00 | 6/6 | 2 → 2 |
| sketch: varied | 114 | 123 % | 0.17 | 11 % | 6 (chalk 32 %) | 94±53 | 85 % at 0° | 4.7 | 4.6 | 106/45 | neither | 1/4 | 1 → 0 |

The head-to-head "conditions" are frameworks: canvas-loop, p5 and pixi. Only the canvas-loop builds have a scene tree, so the p5 and pixi builds are out of reach of a scene-based mirror. Of the canvas-loop builds, character has no brushed marks. Dusk uses brushes only for washes, reeds and grass.

## Frames inspected

All frames are under `scratch/monotony/out/<piece>/`.
- `sk-varied/frame-0000.png`, `sk-dotted/frame-0000.png`, `sk-one-recipe/monotony-map.png`: the sketches look as intended. One-recipe is an even field of identical slanted dabs. Dotted is confetti.
- `ex-paint-mixing/frame-0000.png`: the grass is a regular comb of identical pencil spikes across the bottom. The flag ("45 marks share one technique, pencil 89 %, covering 6 %") matches what is visible.
- `hh-dusk/frame-0079.png` and `monotony-map.png`: the picture is plain fills and washes. The brushed reeds and grass are a small detail in the lower left. The flag (one technique 0.65, ink 93 %) is true and has little visual weight. The ink lines cover under 2 % of the canvas, so the cover gate removes the flag.
- `pc-pointer-forest/frame-0000.png`: the visible repetition is the bubble tree crowns, which are plain shapes. The mirror flags the 420 flower stems (`picture "flowers"` placed 70 times, angle 96°±2). The stems are a few pixels each and are hard to see.
- `pc-thimble/frame-0119.png`: a varied town. The mirror finds no technique (0.26), which matches the frame. The repeated cobblestones are plain ellipses: the plain-shape recipe "ellipse 8-16 px #8a8076" has 1,170 shapes.
- `pc-busy-square/frame-0059.png`: the same as thimble-quay. Repetition is in the cobblestones and crowds, which are plain shapes. The mirror is silent.
- `pc-watercolour/frame-0119.png`: wavy horizontal streaks run across the sky and fields. This is the most visible "one recipe" in the set. The mirror misses it (score 0.14) because the streaks are made with 21 brush variants and many widths. Only "angle 2°±27, 76 % in one sector" points at it. Area-weighted direction does not separate it from other pieces: horizontal washes give 85-96 % in one sector in almost every landscape.
- `pc-mochi/frame-0299.png`: the same small ink grass tufts repeat over every lane. The recipe series records this ("ink 2-4 px taper-out: 254 marks in 19 of 24 cells"). The compact form does not flag it, because the blades fan out (angle σ 31°) and they cover little area.
- `pc-fractal-paint/monotony-map.png`: the narrow places are the repeated rule motifs, which the program makes by design.

## Where it was right and where it was wrong

Right:
- It separated all four calibration sketches on the measures the survey predicts. Dotting has the clearest split: 100 % against at most 11 % on every real piece.
- With the cover gate, it printed nothing on the 8 real pieces, which look fine. Without the gate, its 3 flags were true statements about a small detail.
- It found real narrow recipes that are visible in the frame: the paint-mixing grass comb and the mochi tufts (in the full form only).

Wrong or blind:
- It is blind to repetition in plain shapes. In these pieces, that is where repetition is most visible. A plain-shape recipe count finds the cobblestones, but it cannot tell intentional texture from monotony.
- It missed the watercolour streaks. Monotony made with many brush variants (different opacity, load or width) has a low score, because brush identity counts every field change as a new technique.
- The pressure profile adds to the score in every piece where the agent never set pressure: everything defaults to `taper`.
- Zones from generated picture keys (`sheet-0-6`, `sheet-0-29`) break one recipe into many small zones.
- The place score flags texture that is narrow by intent (grass clumps, pavements). aibrush's own pilots show the same behaviour.
- Without the deduplication step, a cross-fade made Clark-Evans R 0. A product version needs this step.

## Output style

The full form (`out/<piece>/monotony.txt`) has 14-70 lines per piece. That is too long for a transcript.

The compact form (`monotony-compact.txt`) prints only facts that pass a threshold, at most five lines, and then the tools. Each fact also requires its marks to cover at least 2 % of the canvas. When no fact passes, the compact form prints nothing. Example (`sk-one-recipe`):

```
monotony:
  brushed marks: 600, their traces add up to 75 % of the canvas area
  600 brushed marks share one technique with jitter (0.86): one brush bristle (covering 75 % of the canvas), length variants 1.9, width variants 1.0, angle 20°±6
  mark places form a grid with jitter (0.94): the step to the next mark repeats the previous in 30 %, nearest-neighbour σ/mean 0.11
  at hand: brush presets and fields (brush-strokes.md), gesture pressure and wobble (brush-gestures.md), run --zoom, run --scene
```

The lines state numbers and name tools. They do not say what to do. One phrase, "looks like one technique with jitter", is aibrush's verdict wording. A product version should keep only the numbers.

## Would it help a sketch agent?

- **Extra `cli run` summary section:** no. On the pieces that agents actually made, it would print true facts about details the eye does not see, or nothing. The cover gate makes it quiet, but then it gives no information in every case except the failure it was built for. That failure did not occur in any real piece here.
- **Opt-in flag (`run --mirror`):** this is the right form for the full mirror. An agent that paints a scene from many brushed marks can ask for the mirror after a series, as aibrush's work cycle step 5 does. The flag can write the compact lines to the transcript and the full form plus the cell map beside the frames.
- **Separate debug command:** no. The mirror needs the recorded scene, so a separate command would have to run the sketch again. A flag on `run` costs nothing more.
- **Dotting:** this measure can stand alone. It separated the cases completely and was quiet on every real piece. It fits the existing warning pass as a fact-only line.

## Recommendation

1. **Dotting warning (S).** When 30 % or more of a frame's brushed marks (at least 30 marks) are shorter than 1.5 of their width, and those marks cover at least 2 % of the canvas, print one fact line once per run. The line names brush-strokes.md and gesture pressure. Files:
   - a new `canvas-loop/src/headless/scene/dotting.ts` beside `faint.ts`, with the walk from `detect.ts` (about 120 lines);
   - `canvas-loop/src/headless/scene/surface.ts`, called in `capture` beside `#warnFaint`;
   - a fact in `canvas-loop/facts/brush-strokes.yaml`, produced into `docs/brush-strokes.md`;
   - a recorder-level test with a dotted scene and a varied scene.
2. **`run --mirror` (M), deferred.** Build it after brushed painterly sketches are common. The brush-round exhibits had them, but their sketches were not kept. Re-run this experiment on the next such round first. Files:
   - a new `src/headless/scene/monotony.ts` (detect plus compact wording, about 500 lines);
   - `src/headless/cli/main.ts` and `args.ts` for the flag;
   - `surface.ts`, to measure the last captured frame;
   - the transcript block through `recordBlock`;
   - `facts/perf.yaml` → `perf.md`.
   Before building it:
   - record each shape's call-site line, so that a recipe can name the sketch line that drew it;
   - drop the pressure feature when every mark uses the default;
   - key brush identity on kind plus the fields that change the look most (for example `bristles`, `tip`, `spacing`), and ignore opacity.
3. **Plain-shape repetition:** not in scope for a brush mirror. If it is wanted, it is a different tool, and it has the same problem of telling intentional texture from monotony. File it only if a sketch agent's output shows the problem.

Cost of the experiment code: 835 lines of TypeScript (`detect.ts` 560, `report.ts` 179, `run.ts` 96). Detection time was not measured separately. It is O(n) plus a grid nearest-neighbour search, and it did not noticeably slow the 3,763-mark run.
