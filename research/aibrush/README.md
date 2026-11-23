# aibrush: ideas for canvas-loop

Dated snapshot, 2026-11-23. A survey of [aibrush](https://github.com/neokrasav4ik/aibrush), an oil-painting engine written for LLMs, for ideas canvas-loop could adopt. Read at commit `e6c998a` (engine version file `ВЕРСИЯ`: `8c5ef60`, 2026-11-23). The public repository has 22 commits since 2026-11-16, 62 stars, no issues and no releases. `ВЕРСИЯ` names a private source repository ("aipainter"), so development happens elsewhere and is published here.

aibrush is Python with NumPy and SciPy, AGPL-3.0. No code from it is in this repository. Everything below is a description in our own words, with short quoted phrases translated from Russian. A reimplementation must start from these descriptions, not from their source.

Short URL: B = `https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407`. Engine modules are under `B/движок/кисть/`. The user guide is `B/движок/README_ПОЛЬЗОВАНИЕ.md` (G below), the reference is `B/движок/СПРАВОЧНИК.md` (R below).

## Summary

aibrush and canvas-loop solve different problems. aibrush simulates one oil painting, stroke by stroke, slowly (seconds per stroke for a wide brush) and in great physical detail. canvas-loop renders whole animated sketches on the GPU every frame. Most of aibrush's physics would not fit canvas-loop's frame budget. Its agent tooling transfers better, and that is where most candidates come from.

Ranked candidates (cost in brackets; details in [Ranked candidates](#ranked-candidates)):
1. A monotony mirror for brushed marks, computed from the scene tree (M).
2. A short-stroke ("dotting") warning (S).
3. A param sweep in one run, written as a side-by-side sheet (M).
4. A "views" sheet: squint, value masses, edges, from a frame (S-M).
5. Short painting advice in the brush docs, adapted from their advice section (S).
6. Per-bristle paint reservoir with pressure- and speed-dependent release (M).
7. Paint height from brushed strokes, lit by the existing lit groups (L).
8. Kubelka-Munk mixing for `wet` and bristle colour mixing (S-M).
9. A woven canvas grain option for `v.paper` (S).

Surprises:
- `хватит` ("enough") is not a stopping tool. It answers "how many millimetres of stroke will the paint left on the brush last". Knowing when to stop has no tool; only advice point 7 covers it.
- The hint system deliberately gives facts and at least two tools, in an order shuffled by seed, and never says what to do. canvas-loop warnings name a fix. Their reason: an agent told what to do stops deciding (the "automaton" trap in their advice).
- The monotony detector reads only the stroke log, never pixels. canvas-loop has the same inputs in its scene tree.
- Their help search can cost more than reading the docs: one common word (`нагрузка`, "load") matches 138 lines of the reference, about 108 KB, because single lines run to 7,000 characters.
- No example images exist anywhere: not in the repository, README, issues or releases. Examples are scripts and `.jsonl` stroke logs that render locally.

## What aibrush is

The top-level [README](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/README.md) addresses people and models separately. A model reads the advice section, then the user guide, then searches the reference. The [CLAUDE.md](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/CLAUDE.md) repeats the same entry path.

The agent writes a Python program. It makes a `Холст` (canvas), brushes from nine presets, and calls `х.мазок(points, colour, brush, layer=…)` per stroke. Each stroke is built from simulated hairs, paint on them, pressure, and the relief of paint already on the canvas. There are no stamps or texture images. A canvas writes a JSONL log of every pixel-affecting call; `python -m кисть.повтор log.jsonl` replays it bit for bit.

Sizes:

| File | Bytes | Characters | Lines | Longest line |
|---|---|---|---|---|
| G, user guide | 90,523 | 53,220 | 176 | 2,080 chars |
| R, reference | 326,240 | 202,429 | 1,048 | 6,979 chars |
| Engine modules (`кисть/*.py`) | | | 22,423 | |

Cyrillic is 2 bytes per character in UTF-8 and tokenizes less efficiently than English. A rough estimate (not measured) puts the guide at 20-30K tokens and the reference near 100K.

## Feature table

Status key: has / partial / missing / n/a. A bare doc name (`brush-strokes.md`) is under `canvas-loop/docs/`; a `src/` path is under `canvas-loop/`.

### Painting model

| # | Feature | aibrush source | What it does | canvas-loop status |
|---|---|---|---|---|
| 1 | Bristle structure | [кисть.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/кисть.py), [пряди.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/пряди.py) | Leading hairs, paint-carrying ridges between them, strands of ridges | partial: `bristle` brush, independent bristle strips (`src/gpu/shader-bristle.ts`) |
| 2 | Living furrows | [борозда.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/борозда.py) | Furrow depth varies with tip paint; hairs skip and clump | missing |
| 3 | Paint load and depletion | [укладка.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/укладка.py), [хватит.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/хватит.py) | Reservoir per ridge feeds a tip drop; release depends on pressure and speed; "live" paint carries across strokes | partial: per-bristle `dryAt` from `load` (`shader-bristle.ts`), reset every mark |
| 4 | Wet pickup and mixing | [укладка.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/укладка.py), [смешение.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/смешение.py), [срастание.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/срастание.py) | Ridges pick up wet paint of their layer; mixing in Kubelka-Munk; dirt carried to later strokes until wiped | partial: `wet` and `smudge` smear dabs, linear RGBA mix (`src/gpu/shader-smear.ts`), no layers, no drying, no carried dirt |
| 5 | Pigment mixing | [краска.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/краска.py) | 12-band spectral K/S mixing | missing: `/color` `mix` mixes in OKLab, not as pigment (`helpers.md`) |
| 6 | Paint kinds, glazing | [краска.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/краска.py), example [лессировка.jsonl](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/примеры/лессировка.jsonl) | Opaque, semi-opaque, transparent, glazing, clear medium; transmission depends on film thickness | partial: brush `opacity`, `blend: "multiply"`, `marker`, `wash` (`brush-strokes.md`, `effects.md`) |
| 7 | Coverage from thickness | [укладка.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/укладка.py) | Alpha grows with film thickness | missing: alpha is set per bristle level, not by thickness |
| 8 | Impasto relief and light | [свет.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/свет.py) | Height field of all paint, normals, matte, highlight, optional cast shadow, surface finish | partial: lit groups light shapes by `material` `bevel` and `relief` (`light.md`, `src/gpu/material.ts`, `src/gpu/light.ts`); strokes write no height |
| 9 | Canvas grain | [зерно.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/зерно.py) | Woven-thread height field; a half-empty brush touches the bumps | partial: `v.paper` value-noise tooth (`brush-gestures.md`, `src/gpu/shader-paper.ts`) |
| 10 | Dry brush | preset [сухая.json](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/пресеты/сухая.json) | Low load, breaks into islands on relief and grain | partial: `bristle` with low `load`, `chalk` |
| 11 | Soft brush | [мягкая.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/мягкая.py) | Domed tip; edge fades; blending without bristle gaps | partial: `wash`, `airbrush` stamps |
| 12 | Fan and ragged brushes | R, «Кисть» | Tufts lay 3-14 lines per stroke | missing |
| 13 | Palette knife | [нож.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/нож.py), [правка.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/правка.py) | Rigid edge on hard support; scrapes wet paint into a roll; cuts dry ridges | missing |
| 14 | Masking tape | [скотч.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/скотч.py) | Paint lands on tape; removal leaves a mask edge; fluid paint bleeds under | partial: `v.clip`, `v.mask` give the clean edge without edge physics (`draw-layout.md`) |
| 15 | Lifting | [снятие.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/снятие.py) | Rag, scraper, brush handle (sgraffito) | missing: group `erase` only (`effects.md`) |
| 16 | Drying and layers | G §4, R «Понятия» | Paint dries only on an explicit call; mixing only within wet paint of one layer | n/a: canvas-loop has no time-persistent canvas; a frame is redrawn from the model |

### Agent tooling

| # | Feature | aibrush source | What it does | canvas-loop status |
|---|---|---|---|---|
| 17 | Work cycle | G §1 | Probe, lay a chunk, crop, measure, mirror, revise | partial: The loop in `canvas-loop/AGENTS.md` (write, run, read transcript, fix) |
| 18 | Crop with reference | [глаз.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/глаз.py) `взгляд` | Region at integer zoom, target beside it at the same scale | partial: `run --zoom`, `cli zoom` (`perf.md`); no reference beside |
| 19 | Views sheet | [глаз.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/глаз.py) `виды` | Nine panels: squint, value masses, tone, chroma, warm/cool, edges, thickness, wetness, stroke directions | missing |
| 20 | Far view with worst spots | [глаз.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/глаз.py) `обзор` | Whole sheet with 3-5 boxes where it differs most from the target, each at 1:1 | missing; `cli diff` compares two frames |
| 21 | Stroke answer | [ответ.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/ответ.py) | Each stroke returns measured colour, coverage, gaps, width, wet pickup, breaks, edge | partial: the faint-mark warning measures one property per mark (`perf.md`) |
| 22 | Hints | [подсказки.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/подсказки.py) | Facts with numbers plus two or more tools; no instruction | has, in another form: `cli run` warnings, each naming a fix |
| 23 | Monotony mirror | [однообразие.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/однообразие.py) | What a series of strokes has in common, and whether their places form a grid | missing |
| 24 | Manner from a sample | [манера.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/манера.py) | Palette, tone spread, edges, directions, stroke length and width of a painting image and of the canvas, one ruler | missing |
| 25 | Paint left on the brush | [хватит.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/хватит.py) | Simulated bench: millimetres before coverage halves | n/a: no persistent load |
| 26 | Calibration tables | [калибровка.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/калибровка.py), [фактура.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/фактура.py), [край.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/край.py) | Inverse functions: the load that gives a coverage, furrow strength or edge softness | missing; the brush table gives "typical `weight`" only (`brush-strokes.md`) |
| 27 | Variants of a chunk | [варианты.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/варианты.py) | n attempts of one region in forked processes; pick one by eye into canvas and log | missing |
| 28 | Parameter sweep | [перебор.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/перебор.py) | Same strokes at several values of one parameter; one "before \| variants" sheet with measures | missing; params are changed one run at a time |
| 29 | Stroke log and replay | [журнал.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/журнал.py), [повтор.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/повтор.py) | Every call as JSONL; replay with checkpoints, `--stage`, `--object` | has, in another form: the sketch is the record, and a re-run reproduces the pixels (`AGENTS.md`) |
| 30 | Notes in the log | G §1 (`х.заметка`) | "What I saw, what I change" stored beside the strokes | has: `run --note` with `CANVAS_LOOP_CHECKPOINTS` (`README.md`) |
| 31 | Retroactive edit | [задним.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/задним.py) | Change log lines by filter (recolour, shift, delete) and rebuild only what they touch | n/a: edit the sketch and re-run |
| 32 | Help search | [справка.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/справка.py) | Print reference lines holding all words, under their section heading | partial: `Looking for:` rule, index in `start.md`, topic files |
| 33 | Needs map | G «Карта» | Table: need, the tools for it and how they differ, reference line ranges | has: the Index in `start.md` |
| 34 | Symptom table | G §5 | About 60 rows: what you see, the cause, the fix | partial: "a table of mistakes and what you see" (`draw-basics.md`) |
| 35 | Limits list | R «Чего движок пока не умеет» | What the engine cannot do yet | partial: scattered through topic files |
| 36 | Advice section | README | Seven points against the "compare-to-target automaton" | partial: Audit norms in `canvas-loop/AGENTS.md` |

## Brush effects in detail

This section describes each visible effect so that a clean reimplementation can be designed without reading their code. Numbers are theirs, at their native scale of 8 px per mm. Where a formula is given, it is our restatement of the idea, not their code.

### The stroke as a cross-section dragged along a path

A stroke is a cross-section profile of paint film, pulled along a path.
- **Path.** Input points become a spline, resampled at a step of at most 0.5 px. Each sample has pressure, speed and a brush angle that lags behind the path direction.
- **Leading hairs** stand 2-3 px apart across the brush. Under each tip the film is thin: this is a furrow.
- **Ridges** lie between leading hairs. A ridge carries paint. It has its own reservoir, its own paint colour, and its own drop on the tip.
- **Strands** group 3-7 ridges. A strand has a shared length (when it lifts off), load, tone offset and lag.
- The brush composition is rebuilt from the stroke's seed each time.
- **Contact.** A ridge touches the canvas when pressure exceeds its strand's threshold. With more pressure the footprint widens and strands spread apart. Thresholds depend mostly on the strand, so a strand lifts off almost at once, and the tail ends in strands, not needles.
- **Raster.** The profile is sampled every 0.5 px across, written to a grid at twice the canvas resolution with a 3×3 kernel, then folded 2×2. Furrow edges are one pixel sharp without beading on diagonal strokes.

canvas-loop's `bristle` brush (`src/gpu/shader-bristle.ts`) has a simpler version: `bristles` strips at evenly spaced offsets with random `spread`, each with its own strength (0.55-1.0) and thickness, spreading with pressure (`0.35 + 0.65 × pressure` of the half width). Each strip's alpha is quantized into 5 levels and drawn as runs. There are no furrows between strips, no strands, and no lag.

### Living furrows

A furrow is the trace of a leading hair's tip. In aibrush its depth and fill change along the stroke; its position does not.
- **Tip reserve.** The tip's paint runs out and refills from the reservoir higher on the hair. A full tip lets paint flow in behind it: a shallow, narrow furrow. An empty tip scrapes: a deep, wide furrow, down to the bottom of the film for a stiff hair. Consumption is counted in paint spent (pressure × contact), not in path length.
- **Skip.** A hair catches, bends and jumps forward 1.5-4.5 px without touching. Where it lands it leaves a small drop, a bright point under light. Skips are more frequent in thick paint, under a light hand, and always on a ridge of underlying paint.
- **Clumping.** Neighbouring hairs stick together and part. The ridge between them sinks, and two furrows read as one wide one. Pressure spreads the hairs and removes clumping.

### Paint load and how it runs out

The model has two stores per ridge: a **reservoir** in the hair body and a **drop** on the tip.
- Drop capacity ≈ film thickness × a length λ, where λ = max(carry × brush width, 4 px). Ridges near the brush edge hold less.
- Every 2 px of path, paint moves reservoir → drop → canvas. Release per step grows with pressure (roughly √(pressure / 0.8)). A slow hand releases more: a factor like ((1 + 1/v₀) / (1 + v/v₀))^(0.35 + 0.5 × viscosity), with v₀ = 2. A nearly stopped brush leaks extra paint.
- Under light pressure a full thick-paint brush leaves a thicker ridge of paint; heavy pressure flattens it and pushes the surplus to the sides.
- The tip refills from the reservoir while the reservoir lasts. The reservoir drains in proportion to paint spent.
- **As a ridge empties it lays narrower and sparser, not thinner.** The deposited thickness factor is clamped (drop/full between 0.45 and 1.6). Coverage per ridge is roughly drop/full, modulated by an uneven reserve along the stroke and by the underlying relief, then passed through a steep ramp. So a dry trace is sharp broken lines, not a haze. Their notes say a thinning haze read as "a sticker".
- **Live paint.** `к.набрать(colour, amount)` puts a finite amount on the brush. Strokes without a colour spend it, and the trace gets poorer stroke by stroke. Without an amount the brush is full at every stroke.
- **End shapes.** Lift-off with pressure leaves a blob at the end. `'подъём'` (lift) ends in a wedge. A short stroke (1.3-3 widths) comes out narrower than the brush, because the brush lands and lifts within it.
- **Dry-brush release.** A field `reserve` (in brush widths) starts the stroke dense and then breaks it into islands.

canvas-loop: each bristle has a `dryAt` distance derived from `load` × the mark's length plus 8 widths, jittered, shorter for outer bristles. Past 70% of `dryAt` its alpha fades smoothly, and random 2.5 px gaps open as it dries. Load does not depend on pressure or speed and does not carry between marks.

### Wet pickup, mixing and carried dirt

- Mixing happens only with wet paint of the same layer. Paint on a dried layer or another layer stays clean under a new stroke. Their example: L 107 mixed against 206 unmixed.
- Paint dries only when the program calls `х.подсушить(fraction, area=…)`. Time does not pass on its own.
- **Pickup.** Each ridge removes a fraction of the wet film under it, roughly pickup × (0.4 + 0.6 × pressure) × wet / (wet + 0.05 × reference thickness), capped at 0.92. The removed volume goes into the tip drop and mixes there in K/S space with the brush's own paint. The mixed drop is laid further along.
- **Cushion.** A loaded brush rides on a cushion of its own paint. It reaches the paint underneath only when pressure pushes through. The cushion thins over about five brush widths of travel.
- **Edges on wet paint.** Outer ridges give little of their own paint and relay the paint under them. The colour transition at the stroke edge comes out toothed, at a depth of 2-15 px (scaled to brush width) that varies along the stroke.
- **Ridge of surplus.** Picked-up paint that does not fit on the tips is pushed out as a ridge beyond the stroke edge.
- **Dirt.** Paint picked up stays on the brush and appears in the next 2-3 strokes until `к.вытереть()` (wipe). A hint fires when a dirty brush lays foreign tone far from where it picked it up.
- **Blending.** A wiped soft brush (load 0) moves only wet paint of its own layer. Over wet paint a soft brush removes as much as it lays, so tone does not build; it builds only over dry paint. Many passes over one wet spot turn it grey.

canvas-loop's `wet` and `smudge` (`src/gpu/shader-smear.ts`) are dab-based: each dab picks up the pixels under it into a carried buffer (`strength` sets how much is kept), optionally mixes in the stroke colour (`color`), and lays the buffer down through a hard or soft round tip. The mix is a linear blend of RGBA. There is no film, no layer or wet state, and nothing carries to the next mark.

### Pigment mixing (Kubelka-Munk)

- Colour becomes a 12-band reflectance curve over 400-700 nm. Three smooth basis spectra (sigmoid edges near 492 nm and 588 nm) sum to one; linear RGB weights them. Reflectance is kept between 0.008 and 0.985.
- Scattering S = R + 0.15 (light pigments scatter more, as white does, so black does not swallow white at the first drop). Absorption K = (1 − R)² / (2R) × S.
- K and S mix linearly by fraction. Reflectance returns via R = 1 + q − √(q² + 2q), q = K/S, and back to RGB by least squares on the same basis. A colour that is not mixed survives the round trip exactly.
- Their limits list notes blue over wet cream turns green at the seams.

Cost: 24 floats per colour and a per-band square root. On the GPU this is cheap per pixel; the cost is the carried state in `wet`.

### Paint kinds and glazing

- Each paint has a **turbidity**: the fraction of the film that covers with its own colour. Opaque 1; semi-opaque and transparent are constants in their numbers file (transparent is 0.03); glazing 0; medium is a colourless film that adds only thickness.
- **Coverage from thickness.** Alpha = 1 − exp(−h / τ), with τ scaled by the brush's hiding power. Thin film shows through; thick film covers.
- **Transmission.** The clear part of a film darkens what is under it, as light passes through twice: transmitted = colour^(thickness × (1 − turbidity) / k).
- Consequences they document: a light veil covers 2-5× less than a dark one at the same load; "transparent" at turbidity 0.03 still lightens a dark ground (L 23 to 40-54); a glaze with a narrow brush is paler than with a wide one at the same load, because load is a film thickness defined for a 40 px brush.
- **Thinner** (`разбавитель`, 0-1) makes the film thinner, more transparent and level, and makes dry breaks last longer.
- **Level** (`ровно`) lets opaque fluid paint close its furrows and join neighbouring wet strokes without a seam.

canvas-loop approximates glazing with `opacity`, `blend: "multiply"` (the `marker` default) and the `wash` brush and effect. None depends on film thickness.

### Impasto relief and lighting

- Every layer keeps a thickness field. The relief is the sum, plus the canvas grain.
- **Normals** come from central differences of thickness, scaled by 2.4 px of height per unit of thickness (a unit is 0.4 mm).
- **Light** is fixed, from the upper left: direction (−0.55, −0.62, 0.56), normalized.
- **Matte factor** = (n · L) / L_z, so a flat surface gives 1. It is clipped to 0-3, then blended toward 1 by a strength (default 0.4: "thin paint barely shows relief, impasto reads"), with a floor of 0.05.
- **Highlight**: Blinn-Phong with the half vector, exponent 24, weight 0.10 × strength, minus the flat surface's own highlight so flat paint gets none.
- **Surface finish** at output: matte (exponent 6, weight 0.02, a slight white haze), semi-gloss (16, 0.40, colour saturated by a power of 1.06), varnish (40, 1.20, power 1.12). The default looks matte; their symptom table warns impasto then looks "like plaster".
- **Interreflection.** A rough face sends less light to the viewer than a flat one. Light paint returns the lost light: lit colour = c × (m + c × D), where D is the window's deficit 1 − blur(m) with a Gaussian of 8 px. Dark paint returns almost none, so furrow shadows stay.
- **Overflow.** Light above white in a channel spreads equally to neighbours below white (Gaussian, σ 8 px), instead of clipping. Without it white impasto went grey under light (−6.4 L).
- **Cast shadow** (off by default): march from each pixel toward the light over the smoothed height field. A pixel darkens when relief stands above the ray. Penumbra widens with distance, approximated by sampling progressively blurred height maps (σ, 2σ, 4σ, 8σ). Far shadows fade toward a step limit.

canvas-loop has lit groups (`light.md`): material layers carry normals, shine and caster height, and `bevel` derives normals from blurred coverage of a shape (`src/gpu/material.ts`, `BevelPlan`). That is a ready lighting pass. What is missing is a height field written by brushed strokes: each bristle strip could add its thickness, and the strip's own ridge-and-furrow profile would give normals. Their matte formula and the subtract-flat-highlight trick map directly onto `shader-light.ts`.

### Canvas grain

A height field computed from threads, not an image. Warp runs top to bottom, weft left to right; at each crossing one lies over the other, alternating. Spacing wanders, each thread has its own thickness, and thickness varies along the thread (slubs). The ground fills the valleys only partly, leaving bumps and pits. The field is a function of canvas coordinates, so any crop matches the whole.

Use: a half-empty brush deposits on the bumps; a hair skips on a thread crest as it does on a paint ridge; the lighting uses grain height.

canvas-loop's paper (`src/gpu/shader-paper.ts`) is two octaves of value noise plus a per-pixel term, read as "valley alpha" lost by grainy brushes. It is isotropic, so it reads as paper, not canvas. A woven option is a small shader change.

### Dry brush

The `сухая` preset is a flat bristle brush, 36 px, two rows, high hair-step jitter, stiffness spread 0.5, reserve 7, viscosity 0.75, pickup 0.25, dryness 0.3, load `'протирка'` (scrub, 0.10). The `'сухая'` load is a half-empty brush loaded at the tip only: the drop never fills from the hair, so the trace breaks wherever the reserve is thin and wherever the surface is low. With grain on, the brush catches thread tops. Field `fibers` adds fibre streaks.

canvas-loop: `bristle` with low `load` dries out along the mark, and `chalk` breaks on the paper grain. Neither breaks on underlying relief, because there is none.

### Palette knife

A rigid smooth edge, deterministic (no random numbers).
- **Support.** The knife does not crush solid material: grain, lower layers and the dried part of its own layer. The edge rests on the top 15% of solid heights under its sole, bends to local relief by a bounded amount, and stands above it by a gap. The gap is the knife's film thickness (its load) times a pressure factor.
- **Cut.** Wet paint above the edge is removed. Under moderate pressure it rolls ahead of the edge; it is pushed out at the edge's ends as side rolls; at lift-off the remainder stays as a lump. The result is a flat plateau with ridges, no furrows.
- **Dry paint.** `х.прижать` passes a knife flat over dried paint and cuts what stands above the blade plane. `х.размочить` (re-wet) makes the dry top skin workable again, but only to a limited depth.
- Shape quirks they document: the trace starts with a "nose" (full width only after about 0.9 of the knife width), and lumps form at the sides.

canvas-loop has nothing like it. A visual approximation without a height field: a hard-edged smear (`smudge` with a hard tip, high `strength`) plus a flat highlight band.

### Masking tape and lifting

- **Tape.** A mask on the canvas. Strokes over it land on the tape; the layers under it are held aside and restored bit for bit when the tape is removed. The tape edge is a height step, seen by hairs like grain. Fluid paint near the edge bleeds under it, deeper with pressure. Wet impasto laid across the edge tears.
- **Rag.** A wad of cloth touches the film with thread tops and folds, which drag stripes along the stroke. It absorbs until saturated, so it lifts less toward the end of a long pass. Pigment that soaked into the ground stays as a stain.
- **Scraper.** A rigid edge across the stroke removes wet paint to the ground and pushes it to the ends as rolls.
- **Handle** (sgraffito). A round rigid end pushes wet paint aside into rolls; from pressure 0.8 it opens the lower layer.

canvas-loop has `v.clip` and `v.mask` for clean edges, and group `erase`. Neither leaves edge physics.

### What canvas-loop already approximates, and what is new

| Effect | canvas-loop today | New for canvas-loop |
|---|---|---|
| Bristle streaks | Bristle strips with offset, strength, thickness (`shader-bristle.ts`) | Furrows between strips; strands; tip-reserve furrow depth; skips |
| Paint running out | `dryAt` per bristle from `load`, smooth fade and gaps | Release by pressure and speed; "narrower, not thinner" breakup; paint carried across marks |
| Wet pickup and mixing | `wet`, `smudge` dabs with RGBA blend (`shader-smear.ts`) | Pigment (K/S) mixing; dirt carried by the next marks; toothed edges |
| Impasto relief and lighting | Lit groups, `bevel` normals from coverage (`material.ts`, `light.ts`) | A height field written by strokes; interreflection; overflow |
| Glazing | `opacity`, `multiply`, `wash` | Coverage and transmission from film thickness |
| Dry brush | Low `load`, `chalk` on paper | Breakup on relief |
| Canvas grain | Value-noise paper (`painterly.ts`, `shader-paper.ts`) | Woven threads |
| Knife, tape, lifting | none | All new |

## Agent-facing tooling

### The work cycle

G §1 sets a six-step cycle, one "chunk" at a time (a chunk is what one function paints and one crop checks):
1. **Probe and load.** Look up the load for a coverage, the furrows or the edge before laying. Otherwise test on a small canvas, `х.проба` (one stroke, canvas untouched) or `х.перебор` (a sweep).
2. **Lay.** A Python loop over places, colour, brush and path. Take a `снимок` (snapshot) and a `пометка` (stage and object label) first. Read the answers of the first strokes.
3. **Crop.** `х.взгляд` at 1× or 2-4×, at most about 600×600 px, with the reference beside it. Open the image and look. "Do not open the whole sheet." Whole-sheet structure through `виды` and `обзор`, or a quarter-scale replay.
4. **Measure.** With engine calls, not your own pixel code. "The number confirms the eye, it doesn't replace it."
5. **Mirror after a series.** `х.однообразие(объект=…)` after tens of strokes of one technique. Monotony is not visible in a 1:1 crop; it is visible from afar.
6. **Revise.** Decide from the crop, roll back, and rewrite the chunk. Do not patch on top.

Two rules close it: "One attempt, one run. Do not cycle through prepared answers until a number fits: that is fitting, not looking." And: write what you saw and what you change beside the attempt. The example [примеры/цикл.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/примеры/цикл.py) keeps a list of attempts, each a dict "saw → change", so the script itself is the lab notebook.

canvas-loop's loop (`canvas-loop/AGENTS.md`) is write, run, read the transcript, fix. It has no notion of a chunk, a fragment test, or a mirror step. Its audit norms ("verify by frames", "self-grades drift; ask for independent eyes") match points 4 and 5 of their advice.

### Eyes: crops, views, far view

- `взгляд`: an 8-bit PNG of a region, integer zoom by pixel replication, with one or more references beside it at the same scale (an image, another canvas, or a colour function f(x, y)). Options hide layers or show only layers below one, and switch surface finish and light.
- `виды`: one sheet of nine panels over a grid of cells (cell = long side / size):
  - squint: lightness blurred by about 1/60 of the long side;
  - masses: the squint in five equal steps between its min and max;
  - tone (OKLab L on a 0-255 grey scale), chroma, warm/cool (a, b projected on the 60° hue axis);
  - edges: lightness step over four cells; an edge is a step ≥ 8 L; hard when more than 60% of the step falls in one cell;
  - thickness and wetness;
  - stroke direction, width and length of the top stroke in each cell, read from the stroke log.
  With a target, the target's squint sits beside the canvas's.
- `обзор`: the whole region scaled down, with 3-5 numbered boxes where mean |dL| against the target is largest (non-overlapping squares), then each box at 1:1, canvas beside target.

Every lightness number is OKLab L expressed on a 0-255 grey scale (grey (v, v, v) has L = v). Their symptom table lists 5-15 L errors from measuring in sRGB channels.

canvas-loop's tools (`perf.md`): `--zoom` crops beside each frame, `--scene` outline, `--outline` boxes, `cli diff`. None shows value structure. A `--views` sheet (squint, five value masses, hard and soft edges) would help any sketch with a composition, not only painted ones. canvas-loop rarely has a target image, so `обзор` matters less.

### Stroke answers and hints

Each `х.мазок` returns the stroke's box plus measures: colour of the trace on canvas (L, C, h), how much it covered what lay there, the body coverage, the fraction of the trace with no paint, width, how much wet paint it took, where and why it broke, and the edge (fringe in px and a word: hard, soft, ragged). Cheap measures come at once; costly ones on first access. The guide tells the agent to read the answers of the first strokes of a batch.

Hints ([подсказки.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/подсказки.py)) print to stderr as `подсказка: <fact> — под рукой: <tool>, <tool>[, …]` ("hint: … — at hand: …"). Design rules:
- a fact without judgement, with numbers;
- at least two tools; their order is shuffled by the sheet's seed and the hint number;
- what to do is not said;
- each kind fires once per object (or layer, stage) per sheet; one line per boundary (object or stage change, save, close), at most three per process; the rest wait in `х.подсказки`;
- state persists in `<log>.подсказки.json` and is rolled back with the log.

Triggers include: 40+ strokes in one object with one brush, one 30° angle sector and one load ("series"); the third start of a stage from the same save; 1,000 strokes since the last look while the whole canvas was output ("eyes"); 10+ empty strokes while fewer than 1% of stroke answers were read; the first stroke of a new layer covering under 0.1; a soft brush over the same wet tile 20+ times; dirt carried; place monotony; dotting; colour by formula (most early strokes not from the palette); neighbouring strokes' named colours within σ 0.010 in a, b and σ 4 in L ("colour spread").

canvas-loop's warnings (`cli run`) are correctness and cost warnings, and each names a fix. That fits them: a fix for a stale model or a faint mark is not a matter of taste. For aesthetic warnings (monotony, dotting) the aibrush rule is worth copying: state the fact and the tools, not a verdict.

### Fragment tests: variants and sweeps

- `х.варианты(chunk, n, area)`: `chunk(region, i)` paints on a copy of a region; n copies run in forked processes from the canvas as it was. Each returns an image, the function's return value and its monotony mirror. `х.взять(v)` puts the chosen one into the canvas and log as if painted directly. Variants can be written to a folder (with a `рядом.png` sheet) and chosen in a later run.
- `х.перебор(strokes, load=[…])`: the same strokes at several values of one parameter (a stroke argument or a brush field); identical seeds, so only the parameter differs. Output: one "before | variants" sheet and per-variant measures (mean colour, changed area, see-through, stroke answers, difference to a target).

This tooling is how they enforce advice point 6 ("a test is cheap; the sheet is expensive"). canvas-loop can change params, but one value per run. A sweep that renders one frame at several values of one param into one labelled sheet would be the canvas-loop form. The `brushes` example (`src/examples/brushes-tea.ts`) is a hand-made version of such a sheet.

### Manner from a sample

[манера.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/манера.py) measures a painting image and the canvas with one ruler, from pixels only, at a working scale of 4 px/mm:
- palette: colour blurred by 0.5 mm, binned in OKLab steps of 0.02; the number of bins covering 90% of area, the effective count exp(entropy), the main 8;
- tone within a patch: σ of L around a 4 mm blur, per pixel, p10/p50/p90; same for colour;
- edges: cells of 0.5 mm; step over 2 mm ≥ 8 L; hard when more than 60% of the step falls in one cell;
- direction: structure tensor of lightness in a window; stroke direction is across the gradient; coherence 0-1; 30° sectors; median difference between neighbouring places;
- stroke length and width: autocorrelation of texture (lightness minus its blur) along and across the local direction, at lags 0.5-16 mm; the lag where it falls to half;
- brush-mark width: chords between edges across the local direction, every 2 mm, kept only when edges continue as a band on the next line and the inside has fine texture;
- the difference: canvas / sample per feature, reported as "narrower" or "wider" from a ratio of 1.5; and 50 mm cells of the canvas that are more uniform or more varied than the sample.

canvas-loop sketches rarely copy a painting, so this is a later idea. The direction and stroke-length measures are also a pixel-only fallback for the monotony experiment below.

### Docs for an LLM

| | aibrush | canvas-loop |
|---|---|---|
| Entry | README advice, then the guide (53K chars), read whole | `start.md`, at most 15,000 chars, read whole (`facts/PRODUCE.md`) |
| Reference | One file, 202K chars, never read whole | 23 topic files, 2-9 KB each, opened from the Index |
| Lookup | `python3 -m кисть.справка <words>`: every line holding all words, with its heading | `Looking for: <need>` before each read; the Index names files and their names |
| Map | Table of needs with reference line ranges for `sed -n a,bp` | Index lines: what each file holds and when to open it |
| Pitfalls | Symptom → cause → fix table, about 60 rows | `draw-basics.md` "Mistakes and what you see" table; facts carry `why` and evidence |
| Source of truth | The docs themselves, edited by hand | `facts/*.yaml`, produced into docs with a fidelity pass |

Token cost. Their search is a grep. Lines are whole paragraphs (median 130 chars, 90th percentile 764, longest 6,979), so a common word returns a large slice: `нагрузка` ("load") matches 138 lines, about 108 KB, and `однообразие` 17 lines, about 37 KB. Line ranges in the map are cheaper, but they go stale with each edit unless generated. canvas-loop's split into topic files under 10 KB, each named in a 15 KB index, keeps each read bounded. Their table of symptoms is the part worth borrowing: it is indexed by what the agent sees, which is how a confused agent searches.

## The monotony detector, for an experiment on canvas-loop frames

Source: [однообразие.py](https://github.com/neokrasav4ik/aibrush/blob/e6c998af7c0c9895c96837e83bb2032844ab2407/движок/кисть/однообразие.py), R «Глаза» and «Проверить себя».

### Inputs

Only the stroke log (JSONL), never pixels. It does not touch the canvas and uses no random numbers. A zone is chosen by object label, stage, layer, area (stroke centre inside a box) or a list of log lines. Strokes on a dropped layer and lifting tools are skipped.

Per stroke it reads:
- **length**: polyline length of the stroke's points;
- **angle**: chord from start to end, 0-180° (0 along x, 90 down);
- **bend**: length / chord;
- **width**: the stroke's size or the brush's;
- **pressure profile**: the stroke's pressure field, end type and entry, or five samples of point pressure;
- **brush**: all brush fields except name and width (brushes made twice with the same fields are one);
- **colour**, **load**, **centre** (middle of the path).
For fan and ragged brushes, length and width are counted per tuft line.

### Statistics

- **Bins.** Length and width in octaves (steps of ×2). Angle in 30° sectors, centred so 0° is the middle of the first. Load in steps of 0.1. Other features as exact values.
- **Effective variants** n_eff = exp(entropy of the bin shares).
- **Narrowness** of a feature = 1 − ln(n_eff) / ln(min(6, number of strokes)). Six effective variants or more scores 0.
- **Score** "one technique with jitter" = mean narrowness of length, angle, width, pressure and brush, 0-1. From 0.5 the report says it looks like one technique.
- **Angles** use axial circular statistics: mean of e^(2iθ), mean angle = arg / 2, σ = √(−2 ln R) / 2 in degrees.
- **Dotting.** Per stroke, length / width, and trace area (length × width plus a disc of the width). A stroke shorter than 1.5 of its width is a "dot". From 30% dots the report adds the dotting sentence. Their calibration: a dotted painting 52%, normal brushwork 3%. Dotting is not in the score.
- **Colour.** Distinct colours exactly (rounded) and "by eye" (OKLab binned at 0.02, about 2 L); named swatches, and the share of strokes not from the palette.
- **Wiping.** The share of strokes with the brush wiped before them; mentioned from 90%, not scored.

### Regularity: grid or random

Over stroke centres, in log order:
- nearest-neighbour distance (k-d tree) and its σ / mean (grid about 0.1-0.3, random about 0.5, a hand following form higher);
- Clark-Evans R = mean nearest distance / (0.5 × √(convex hull area / n)) (grid 1.4-2, random about 1, clustered below 1);
- orientational order: max over m = 2, 4, 6 of |mean e^(imφ)| for the vectors to the nearest neighbour (rows, squares, hexagons give 1);
- step / neighbour: median distance from each stroke to the next in the log, over the mean nearest distance (a hand or a row 1-2; random jumps across the zone);
- repeated step: share of steps that repeat the previous step vector within 25%;
- uniformity of x, y, angle and length: a Kolmogorov-Smirnov D against uniform on the value range, scored 1 − max(D − 0.87/√n, 0) / 0.25.
- grid = max(repeated step, mean(clip((0.35 − σ/mean) / 0.25), clip((order − 0.3) / 0.5)));
- random = mean(1 − clip(|R − 1| / 0.35), clip((step/neighbour − 2) / 4), mean uniformity of x and y, mean uniformity of angle and length);
- from 0.5 the larger names the verdict. Fewer than 5 strokes: "too few".

### Places: a mirror with an address

The sheet is cut into cells of 50 mm (400 px without a scale). A place is zone (object, or layer when unlabelled) × cell, measured from 30 strokes. Per place, each feature's narrowness is a linear ramp clipped to 0-1:

| Feature | Measure | Narrowness 0 at | Narrowness 1 at |
|---|---|---|---|
| brush | share of the most common brush | 0.5 | 0.9 |
| load | σ / mean (or share of the most common named load) | 0.25 | 0.05 |
| width | σ / mean | 0.4 | 0.1 |
| length | σ / mean | 0.6 | 0.2 |
| angle | circular σ, degrees | 30° | 10° |

The place score is the mean. From 0.6 a place is among the worst; at most 8 are listed, and a map PNG colours each cell by its worst place. Their pilots: a portrait's background fill 0.80-0.92, a cobbled pavement 0.69-0.80, the hand-made features of a portrait 0.10.

### Output and wording

`print(х.однообразие(…))` returns words; the object also holds dicts. Translated forms:
- "strokes N — looks like one technique with jitter (0.72)" or "strokes N — different techniques (0.31)";
- per feature: "angle 45°±15 — 60 %", "length p10–p90 (σ/mean), variants 2.3", "one brush" or "brushes 3, the most common 80 %", "pressure profile …";
- "N % of strokes shorter than 1.5 of their width — looks like dotting, not brushwork";
- "places look like a grid with jitter (0.7): the step to the next repeats the previous in 64 % — rows", or "… like uniform randomness (0.6): R 1.0, step to the next 4.2 neighbour distances (jumps)";
- a place: "object «background», box (x0, y0, x1, y1): N strokes, score — narrow: one brush «flat» 100 %, angle 40°±6°";
- with a sample: "the sample has 2.4 times more variants".
The module doc ends: "This is a mirror, not a ban: what to do with the number is the model's decision."

### Hints built on it

Series (40+ strokes, one brush, one 30° sector, one load), place monotony (30+ new strokes, worst place ≥ 0.6), dotting (30+ new strokes, ≥ 30% dots, once per zone). All wait for a boundary and use the fact-plus-tools wording.

### Do `глаз` and `хватит` share machinery?

- `глаз.виды` reads the same log for its direction, width and length panels (the top stroke per cell), but does not compute narrowness. Its other panels are pixel measures.
- `манера` includes the canvas's log-based stroke stats from `однообразие` beside its pixel measures, and the mirror can take a sample's measure to say how many times more variety the sample has.
- `хватит` shares nothing with the mirror. It is a simulation bench: it copies the brush, lays straight 40 mm strokes one after another on an in-memory canvas without reloading, over 12 seeds, and reports the path length until coverage falls below half of a fresh brush's first stroke (mean and σ). `край_для` and `смешение_для` use the same bench pattern.

### Mapping to canvas-loop

canvas-loop needs no log. The scene tree of a frame (`run --scene`) already holds every brushed mark: its points (after transforms), `weight`, `brush` preset and fields, `gesture.pressure`, colour and `seed`. The `name` and group nesting give zones in place of their object labels. So the experiment is:
1. Walk a captured frame's brushed marks; compute length, chord angle, bend, width, pressure profile (five samples of the keyframes), brush identity (preset + fields), colour.
2. Zones: the nearest named ancestor, else the whole frame. Cells: 400 px in place of 50 mm, or scale by canvas size.
3. Apply the bins, narrowness, score, dotting share and regularity above, unchanged.
4. Print a fact line per zone in the transcript, and optionally a cell map overlay like `--outline`.
Test it on `src/examples/paint-mixing-tea.ts` and `brushes-tea.ts`, and on the head-to-head painterly builds. If a mark is generated in a loop with `rng` jitter, the mirror should flag it; a hand-placed composition should not.

Pixel-only fallback for frames without brushed marks (fills, shaders): the structure-tensor direction, coherence and texture autocorrelation from `манера`.

## The advice section

The seven points, and how they apply to canvas-loop sketch agents:

| Point | Applies to canvas-loop? |
|---|---|
| 1. Look and decide first; write the plan in words: primary and secondary, order, brush and direction per part, thick and thin, hard and soft edges | Yes, for painted or illustrated scenes. Not for simulations, where the closed form decides |
| 2. A stroke is a decision; strokes shorter than wide, or the smallest brush over the whole sheet, mean painting pixels; compare the stroke count with a person's | Yes. `brush-strokes.md` already says a bristle or chalk mark shorter than a few widths reads as noise |
| 3. One recipe for the whole sheet means you didn't think; vary brush, direction, thickness and count by area | Yes: a `map` over a grid with one style is the common failure |
| 4. The number confirms the eye; look at the whole sheet area by area | Yes; matches "verify by frames" in `AGENTS.md` |
| 5. The first working result is a draft of the method; write an honest list of weak spots | Yes; matches the audit norm on self-grades |
| 6. Test each decision on a fragment, two or three variants side by side | Yes; canvas-loop lacks the tool (candidate 3) |
| 7. Stop yourself; don't let the client be the first to notice | Yes, as a closing check |

The paint docs should carry a short version: about five lines in `brush-strokes.md`, produced from a new fact in `facts/brush-strokes.yaml`, with a `why` citing this survey. Points 1, 2, 3 and 6 are specific enough to act on. Points 4, 5 and 7 are already in `canvas-loop/AGENTS.md`.

## Ranked candidates

| Rank | Candidate | Cost | canvas-loop files | Why |
|---|---|---|---|---|
| 1 | Monotony mirror over brushed marks: per zone narrowness, score, regularity, worst cells; fact-only wording | M | new `src/headless/` module reading the scene; transcript writer; `facts/perf.yaml` → `perf.md` | Catches the "loop with jitter" look that a 1:1 crop hides; inputs already exist in the scene |
| 2 | Dotting warning: share of brushed marks shorter than 1.5 widths, from 30% | S | same walk as 1, or the existing warning pass; `facts/brush-strokes.yaml` | Their most concrete pitfall number; extends the existing short-mark sentence into a check |
| 3 | Param sweep: `run --sweep name=a,b,c` renders one frame per value into one labelled sheet | M | `src/headless/` CLI and capture; `README.md`; `facts/perf.yaml` | Makes advice point 6 cheap; replaces one-run-per-value |
| 4 | Views sheet: squint, five value masses, hard and soft edges, warm/cool, from a captured frame | S-M | `src/headless/` (beside `zoom`); `facts/perf.yaml` → `perf.md` | Composition faults show in masses, not in crops; pixel-only, works for every sketch |
| 5 | Painting advice in the brush docs | S | `facts/brush-strokes.yaml` → `docs/brush-strokes.md` | Cheap; targets the agent behaviour the tools assume |
| 6 | Bristle reservoir: release by pressure and speed; empty bristles break into narrower, sparser lines | M | `src/gpu/shader-bristle.ts`, `brush-pack.ts`, `brush-strokes.md` facts; brush golden fixtures | Most visible gain in paint realism for the cost |
| 7 | Stroke height field and impasto light: bristle strips write thickness (ridges and furrows) into a material layer that lit groups already shade; subtract-flat highlight, overflow | L | `src/gpu/material.ts`, `light.ts`, `shader-light.ts`, `shader-bristle.ts`, `light.md` facts | Their biggest visual signature; reuses our lighting; touches the frame budget |
| 8 | Kubelka-Munk mixing for `wet` (and an option for bristle colour mixes) | S-M | `src/gpu/shader-smear.ts`, `brush-strokes.md` facts | Yellow over blue gives green today only by RGB luck; K/S makes mixes muddy in the right way |
| 9 | Woven canvas grain as a `v.paper` option | S | `src/gpu/shader-paper.ts`, `src/gpu/painterly.ts`, `brush-gestures.md` facts | Small; reads as canvas instead of paper |
| 10 | Symptom rows for brushes in the mistakes table | S | `facts/draw-basics.yaml` or `facts/brush-strokes.yaml` | Indexed by what the agent sees |

Candidates 1-5 are tooling and docs; 6-9 are renderer work. Candidate 1 can start as the experiment above, run by hand on existing examples, before any CLI flag.

## What not to adopt

- **The full stroke physics** (strands, skips, clumping, cushions, surplus ridges, toothed wet edges). A wide stroke takes seconds on the CPU in aibrush. canvas-loop redraws every frame on the GPU. Take the visible results (candidates 6-8), not the model.
- **Layers, wetness and drying, live paint across strokes, dirt.** canvas-loop draws a frame from the model; there is no persistent canvas between frames. Carried state would break "`draw` reads only `model` and `p`" (`start.md`).
- **The stroke log, replay, checkpoints and retroactive edit.** The sketch is already the record, and a re-run reproduces the pixels.
- **Calibration tables and inverse functions** (`нагрузка_для`, `борозды_для`, `край_для`). They exist because the physics is opaque and slow. canvas-loop's brushes are cheap to try; a sweep (candidate 3) covers the need.
- **Knife, tape, rag, scraper, handle.** No canvas-loop sketch has asked for them; they need a height field first. Revisit after candidate 7.
- **The help search.** A grep over paragraph-long lines dumps large slices of the reference. The `Looking for:` rule with bounded topic files costs less.
- **One giant reference with line-range pointers.** Line ranges go stale; our facts base produces bounded files.
- **`обзор` and difference-to-target measures.** canvas-loop sketches seldom have a target image.
- **Manner from a sample**, for now. Useful only when an agent paints "in the manner of" a reference. Keep it as the pixel fallback for candidate 1.
