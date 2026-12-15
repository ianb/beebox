# Two GPU comparisons, 14 December 2026

A record of two checks run on the owner's machine (an M2 Pro) on 14
December 2026. Claude ran both; Astra 6.3 wrote the comparison scripts.
Neither script is in the repository.

## 1. The restructuring did not change what the GPU draws

**Question.** Figure directories, manifests, the `accepts` declaration and
the scheduler changed how every example and gallery figure is loaded and
driven. Does each still draw the same pixels?

**Method.** The same 68 runs (examples, gallery covers, site figures and
GPU fixtures, each with its inputs) were rendered twice on the GPU: once
from commit `ab2de80` (declared inputs, with figures still single
`*-tea.ts` files) and once from `2a025f4` (figure directories, `accepts`,
SVG coverage merged). Each captured PNG was compared byte for byte, and so
was each run's audio.

**Result.** "68 runs matched, including audio. Identical GPU captures:
726." No capture differed.

**Limit.** This compares the two commits on one machine and one runtime
(headless). It says nothing about other machines or the browser. The
earlier CPU replay (583 matching scene observations; see
[EXPERIMENTS.md](https://github.com/ianb/dapple/blob/main/EXPERIMENTS.md),
"Sparse delivery and recorded scenes") covers the step before `ab2de80`.

## 2. SVG against the GPU, after stage 5 of SVG coverage

**Question.** How far is each figure's SVG from its GPU picture, now that
effects, blends, erase and ink and stamp brushes are drawn in SVG?

**Method.** For each of 43 moments (every gallery cover and every example
preview; some previews have several snapshots), the GPU PNG and the SVG
were rendered from the same inputs. The SVG was rasterized with librsvg
(through sharp), **not in a browser**. The table gives the share of pixels
whose largest channel difference is over 8 of 255, the mean difference and
the maximum, and the features the SVG renderer reported as unsupported.

**What Claude looked at.** The worst pairs side by side. Answer Box and
the Powderhorn atlas plate match closely to the eye; their numbers come
from text edges and thin lines. The "wash" look is visibly flatter in SVG:
no blooms or pigment pooling. Figures with a shader, lighting or bristle
brushes differ as their warnings say they will.

**Not verified.** Additive blending (`plus-lighter`) and text weight in
Chrome, since librsvg is not Chrome. Pointer Forest's SVG is about 106 MB,
which is not usable live. Both are open (see
[the index](README.md#still-open-from-these-records)).

```
over_8_pct	mean	max	figure@moment	folder	unsupported_during_replay
100.000	79.191	122	src/examples/shader@preview	041-shader	shader
99.926	40.201	161	gallery/pixel-river-walk@cover	012-pixel-river-walk	shader
92.629	46.586	170	src/examples/night-room@preview	033-night-room	lighting
61.823	12.593	255	src/examples/looks@preview#2 wash	031-looks	
59.549	53.758	226	gallery/day-and-night@cover	005-day-and-night	bristle,shader
59.025	18.292	246	gallery/neon-herbarium@cover	008-neon-herbarium	lighting,bristle
54.848	13.408	255	gallery/busy-square@cover	001-busy-square	bristle
47.239	10.813	187	gallery/watercolor-diorama@cover	020-watercolor-diorama	bristle
43.502	8.214	89	gallery/night-canal@cover	009-night-canal	bristle
42.215	14.465	209	gallery/cavern-saucer@cover	003-cavern-saucer	bristle
41.592	21.325	169	src/examples/looks@preview	031-looks	
34.262	13.387	150	src/examples/paint-mixing@preview	035-paint-mixing	smudge,wet,bristle
28.846	7.023	172	gallery/thimble-quay@cover	019-thimble-quay	bristle
27.288	7.286	172	gallery/powderhorn-atlas-plate@cover	014-powderhorn-atlas-plate	
13.605	11.197	202	src/examples/brushes@preview#0 bristle, taper	023-brushes	bristle
13.176	3.776	226	gallery/powderhorn-picture-book@cover	015-powderhorn-picture-book	
9.696	3.873	135	gallery/pointer-forest@cover	013-pointer-forest	bristle
9.475	10.060	251	gallery/fractal-paint@cover	007-fractal-paint	bristle
9.313	7.314	173	src/examples/paint@preview	036-paint	bristle
8.209	2.428	153	gallery/fence-weaving@cover	006-fence-weaving	
5.264	2.867	227	src/examples/answer-box@preview	021-answer-box	
4.667	2.353	235	gallery/periodic-trends@cover	011-periodic-trends	
4.562	1.962	238	gallery/pendulum-lab@cover	010-pendulum-lab	
4.505	2.463	77	gallery/coded-and-generated@cover	004-coded-and-generated	shader
3.525	1.550	226	src/examples/town-map@preview	043-town-map	
2.370	1.180	218	gallery/swiss-water-poster@cover	018-swiss-water-poster	
2.063	0.681	195	src/examples/scale@preview	040-scale	
1.508	0.408	89	src/examples/regions@preview	039-regions	
1.310	0.547	142	gallery/silhouette-theatre@cover	017-silhouette-theatre	
1.194	0.826	218	gallery/robot-drawing-table@cover	016-robot-drawing-table	bristle
1.150	0.468	115	src/examples/sound@preview	042-sound	
0.820	0.587	194	src/examples/orbit@preview	034-orbit	
0.746	0.541	149	src/examples/images@spin	026-images	
0.745	0.493	149	src/examples/images@reduced	027-images	
0.699	0.787	61	src/examples/brushes@preview#2 ink	023-brushes	bristle
0.676	0.216	182	src/examples/pan-zoom@preview	037-pan-zoom	
0.658	0.245	108	src/examples/bounce@preview	022-bounce	
0.601	0.386	224	src/examples/pendulum@preview	038-pendulum	
0.462	0.612	150	src/examples/motion@preview	032-motion	
0.417	0.802	34	src/examples/brushes@preview#8 marker, even	023-brushes	bristle
0.410	0.526	114	src/examples/effects@preview	025-effects	
0.376	0.698	144	src/examples/lamps@lit	030-lamps	
0.376	0.676	144	src/examples/lamps@warming	029-lamps	
0.376	0.533	144	src/examples/lamps@dip	028-lamps	
0.311	0.814	46	src/examples/brushes@preview#6 chalk	023-brushes	bristle
0.190	0.593	34	src/examples/looks@preview#1 plain	031-looks	
0.086	0.450	68	src/examples/creature@preview	024-creature	
0.063	0.736	20	src/examples/brushes@preview#4 pencil	023-brushes	bristle
0.001	0.651	9	gallery/call-of-cthulhu@cover	002-call-of-cthulhu	
0.000	0.747	3	src/examples/brushes@preview#11 wash, swell	023-brushes	bristle
0.000	0.706	3	src/examples/brushes@preview	023-brushes	bristle
```
