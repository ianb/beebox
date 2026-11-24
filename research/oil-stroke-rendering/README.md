# Oil stroke rendering: how tools and papers make paint read as paint

Dated snapshot, 2026-11-23. Research for canvas-loop's oil brush (plan `beebox/docs/plans/canvas-loop-oil-paint-effects.md`, workstream canvas-brushes), after prototype round 3 (`scratch/oil-plan/round3/NOTES.md`). The boxholder's verdict on round 3: "definitely better, but not better enough". This note surveys how tools and papers render thick oil strokes. It tests one hypothesis with an offline experiment: a shared colour-and-height canvas lit once is the missing piece. It ends with a ranked recommendation for the next prototype.

All images, scripts and downloads are in `scratch/oil-research/` (gitignored). Each image folder has a `SOURCES.md` with URL and licence. Most tool images are copyrighted and kept as reference only.

## Summary

- **Every tool and paper that makes paint look thick lights one shared height field, once.** Corel Painter (Impasto, Thick Paint), Rebelle (RealShader), Krita's impasto workflows, Hertzmann 2002, Hays and Essa 2004, IMPaSTo and Wetbrush all do this. None lights each stroke separately. Per-stroke lighting, as in our rounds 1–3, appears only in Lu et al. 2010, whose figures have no ridges where strokes meet.
- **The height composition rule matters as much as the lighting.** Hertzmann 2002 tried adding heights and rejected it because hidden strokes showed through. He composites height with ordinary "over" plus a small offset that grows with stroke order. Our experiment reproduces this: additive height (variant B) is busy, and "over" or "scrape" (C, D, G) is clean.
- **The boxholder's reference is lit far more weakly than the van Gogh close-ups we tuned round 3 against** (`scratch/oil-research/ref-crops-4x.png`). Its strokes are flat-brush dabs with blunt ends. They carry fine, low-contrast bristle streaks and thin light and dark lines where one stroke's edge lies over another. Those overlap lines are the cue per-stroke lighting cannot make. Stronger relief does not supply them.
- **Recommendation.** Write height beside colour in each picture tile, using "scrape-over" blending in fixed function. Light each tile once, at low relief, after drawing. Pick the colour each stroke pulls along on the CPU, from the strokes under its start. Cost L. The runner-up (S) keeps per-stroke lighting but retunes it toward the reference: lower relief, blunt ends, two-colour streaks and a 1 px contact shadow. The runner-up is the fallback if the L cost is refused.

Reference sheet: `scratch/oil-research/sheet.png`.

## Where we are

Round 3 bakes each stroke's own height function into its colour in the mark atlas: edge beads, furrows, a start blob and crest specular. It costs 215–223 ms GPU on the 13,778-stroke night demo, 145 ms of it in the strip shader, which takes 4 subsamples. The notes list four gaps: weak light and shadow, combed tops, thin ragged ends where real paint ends in a blob, and no interaction between strokes. They also name the limit: wet drag, a ridge where one stroke shoves another, and lighting of the combined height all need a shared paint layer.

## The experiment

`scratch/oil-research/exp/dabs.py` (numpy, run with the aibrush venv's Python) renders the same 260 dabs, 10–20 px wide, in seven ways. Each mark uses the same height function, a simplified round-3 profile with blunt flat-brush ends, and the same streak tone. Only the composition and lighting change. The outputs are `exp/out-r1/` (round-3 relief), `exp/out-r04/` and `exp/out-r02/` (0.4 and 0.2 of it), each with a sheet `exp/exp-sheet-*.png` at 1:1 and 3×.

| Variant | Rule | What it shows (relief 0.2, `exp/exp-sheet-r02.png`) |
|---|---|---|
| A | Each dab lit from its own height, colour composited (round 3) | Strokes read as flat decals laid on top of each other. Nothing marks where one dab covers another except the colour change. |
| B | Shared height, additive (`H += a·h`), lit once | Every earlier stroke's outline shows through later ones as an engraved line. It looks busy and crazed. |
| C | Shared height, scrape then add (`H = H·(1 − a·0.65) + a·h`) | Clean. A thin light line on the upper-left edge and a dark line on the lower-right edge of each stroke that lies over another. |
| D | C plus a plough ring (scraped volume pushed 1–2 px outside the stroke) | As C, with a slightly raised rim. The difference from C is small at 1:1. |
| E | D plus colour pickup (colour under the stroke's start, dragged into the furrows and fading along the stroke) | Broken colour inside each stroke. Strokes look wet-on-wet. This is the largest gain after the overlap lines. |
| F | E with 4 fixed procedural height tiles (exemplars) in place of the height function | Indistinguishable from E at 10–20 px. |
| G | Hertzmann's rule: height "over" plus 0.15 px × stroke order | Strong, even steps at every overlap. It reads as layered paper cutouts, matching Hertzmann's own caveat ("shiny, static"). |

Conclusions from the experiment:
1. A shared height lit once draws the overlap lines that the reference shows, most visibly in its white lamp burst. Per-stroke lighting cannot draw them at any relief.
2. Relief 0.2–0.4 of round 3's is closer to the reference. At round-3 relief (`exp-sheet-r1.png`) every variant looks embossed.
3. "Scrape" (C, D) beats both "add" (B) and Hertzmann's order offset (G). It needs no stroke counter, and its height stays bounded (below `h_max / 0.65`), so it fits in a 16-bit float.
4. Pickup (E) is worth having. Exemplar height tiles (F) add nothing at this size.

The experiment is a CPU mock. It does not check the WebGPU blend path, precision or speed.

## Tools

| Tool | Model | Height and light | Pickup | What it buys | Sources |
|---|---|---|---|---|---|
| **Rebelle** (Escape Motions) | Bristle brush engine plus a wet simulation. Oil tool: Loading, Oiliness, Length, Dirty Brush, modes Paint / Mix / Blend. | Impasto Depth 0–10 and Gloss 0–10, global or per layer. "RealShader" lights the paint with photographic environment maps, not one light. Optional raytraced "SoftShadows". 8.3 exports a 16-bit EXR heightmap, so the height is a canvas field. | Dirty Brush keeps picked-up colour. Pressure moves between painting and mixing. Internals not published. | The most convincing digital impasto found (`scratch/oil-plan/round3/refs/09-…`). Broad, soft sheen from the environment map, multi-colour streaks inside strokes, crisp overlap edges. | [manual: oil](https://www.escapemotions.com/products/rebelle/manual/8/interface/panel-properties/oil/), [visual settings](https://escapemotions.com/products/rebelle/manual/8.2/interface/panel-visual-settings/), [impasto blog](https://www.escapemotions.com/blog/impasto-trends-2026), [EXR export](https://digitalproduction.com/2026/08/05/rebelle-8-3-adds-exr-heightmap-export/) |
| **Adobe Wetbrush** (Chen, Kim, Ito, Wang, SIGGRAPH Asia 2015) | 40–600 mass-spring bristles; FLIP particles near the brush; a density grid up to 4096×4096×64. | Ray casting through the density volume; normals from the density gradient; 64-ray ambient occlusion. | Bidirectional, through the brush, RYB mixing. | Their Fig 14 against ArtRage 4 and Fresh Paint is the most realistic stroke in this survey. 30–110 FPS on a TITAN X with CUDA. They state that stamps and 2.5D height fields give "insufficient stroke variation". | [paper](https://wanghmin.github.io/publication/chen-2015-wgb/Chen-2015-WGB.pdf), [US9600907B2](https://patents.google.com/patent/US9600907) |
| **Adobe Fresco Live Oils** | "Physics-driven simulation" (Wetbrush lineage, presumably). | No published detail. | Flow, Paint Mix, Reload colour. Oils never dry. | — | [help](https://helpx.adobe.com/fresco/using/mixer-brushes.html) |
| **Corel Painter** (Impasto, Thick Paint) | Impasto: a depth layer beside colour since Painter 5. Thick Paint: a newer layer type with "Visible Depth". | Depth from the luminance of the control medium: light areas gain depth, black stays flat. One global Surface Lighting: lights on a sphere, brightness, concentration, exposure, Shine. Too much Shine looks metallic. Wrong lighting "can wash out the effect". | Thick Paint pushes and mixes. Internals not retrievable (503). | The original "depth layer, lit globally" design. "Depth Only" mode raises texture without colour. | [Impasto lighting and depth](https://product.corel.com/help/Painter/540111155/Corel-Painter-en/Corel-Painter-Impasto-lighting-and-depth.html), [Thick Paint performance](https://learn.corel.com/tips/improving-thick-paint-performance/) |
| **Procreate** | Stamp (shape) plus grain texture, with Wet Mix: Dilution, Charge, Attack, Pull, Grade, Blur, Wetness Jitter. | No height channel documented. Impasto packs most likely bake light into the shape and grain images (unconfirmed). One pack ("The Perfect Oils", Eldar Zakirov) adds a tutorial for an embossed layer over the flattened image. | Pull drags canvas colour into the stroke. Charge thins paint along it. | Broken colour from pickup and charge. The height look is a 2D fake. | [Brush Studio](https://help.procreate.com/procreate/handbook/brushes/brush-studio-settings), [The Perfect Oils](https://creativemarket.com/Ldarro/6441075-UPD%21-SALE%21-86-PROCREATE-oils-brushes) |
| **Krita** | Color Smudge engine: smudge length, dulling (samples colour under each dab), colour rate. 5.0 adds **Paint Thickness**: lightness tips paint into a separate per-layer height map, modes Overwrite or Paint over. | Two documented tricks. (a) **Light baked into the tip**: invert the tip, run the Phong Bumpmap filter on it, save it in Lightness Map mode (`tools/krita-doc-lightness-map-strokes.png`). (b) **Live impasto**: a clone layer of the paint with a Phong-bumpmap filter mask, i.e. a shared height lit once (`tools/krita-impasto-layers-demo2-vangogh-style.jpg`). | Smudge with dulling. | (a) is round 3's approach in a raster tip. (b) is the closest public match to the boxholder's reference style: low relief, streaks and pickup. | [Color Smudge](https://docs.krita.org/Color_Smudge), [heightmap tips](https://docs.krita.org/tutorials/krita-brush-tips/bristle_from_heightmap_brush_tip.html), [realtime impasto](https://krita-artists.org/t/realtime-impasto-effects-using-layers/5653), [bumpmap template](https://krita-artists.org/t/alpha-bumpmap-impasto-template/37191), [Phong filter](https://docs.krita.org/en/reference_manual/filters/map.html) |
| **ArtRage** | Oil: Loading, Thinners (about 50% flattens, 75%+ is translucent), Stiffness (bristle texture). | A canvas "Lighting" toggle makes paint and canvas texture. Turning it off removes the texture, so the depth is a lit canvas field. Chu et al. 2010 say ArtRage 3 sweeps a 1D texture along the stroke. | Picks up thick paint it passes over. | Long, smooth, very glossy ridges (Wetbrush Fig 14a). | [oil settings](https://www.artrage.com/manuals/natural-media-tools/oil-paint-settings/), [canvas](https://www.artrage.com/manuals/the-canvas/) |
| **MyPaint** | Dabs with a smudge colour per bucket, resampled by `smudge_length`; spectral mixing when `paint_factor > 0`. | No height. | Smudge bucket. | Colour pickup only. | [libmypaint](https://raw.githubusercontent.com/mypaint/libmypaint/master/mypaint-brush.c) |
| **Expresii** | Watercolour and ink (MoXi lineage). | No oil or impasto found. | — | Not relevant. | [Digital Production](https://digitalproduction.com/2016/08/13/expresii-paint-tool/) |

Photoshop's Oil Paint filter (controls: Stylization, Cleanliness, Scale, Bristle Detail, Angle, Shine) also lights a derived relief once over the image. Adobe's help page was not reachable, and the algorithm is unconfirmed.

## Papers

| Paper | Height: how strokes combine | Lighting | Cost and look | Sources |
|---|---|---|---|---|
| **Hertzmann 2002, "Fast Paint Texture"** (NPAR) | A height image built with ordinary alpha blending. Each stroke writes its texture height **plus a constant that grows with stroke order**, so later strokes sit higher and every boundary is a step. "The height map is not cumulative": adding was rejected because hidden strokes show through. Small strokes use a constant-height texture. | One pass over the image: normals from height derivatives, Phong. The colour image is the plain composite. | 10,000–40,000 strokes in under 10 s on 2002 hardware. The author notes a "shiny, static" look (`papers/hertzmann2002_p5_fig6_lighting_styles.png`). | [PDF](https://www.dgp.toronto.edu/papers/ahertzmann_NPAR2002.pdf) |
| **Hays and Essa 2004** | Adopts Hertzmann's height compositing. Brush height maps are cropped from real paintings. Multiplying colour by the texture darkened the image; using the texture as height fixed it. | One light direction for all strokes, diffuse plus specular. | Video rate. `papers/hays2004_p6_fig8_textures_as_height_maps.png` | [PDF](https://faculty.cc.gatech.edu/~hays/papers/IVBPA_Final.pdf) |
| **Lu, Sander, Finkelstein 2010** | Per stroke, per sprite: texture intensity is height, lit in the pixel shader. No global height. | Colour × (N·L), fixed light, no specular. | Real-time. No ridges where strokes meet: the closest published match to our rounds 1–3, and its figures look flatter than Hertzmann's. | [PDF](https://gfx.cs.princeton.edu/pubs/Lu_2010_IPS/lu_2010_ips.pdf) |
| **Semmo et al. 2015** | No strokes: noise smeared along the flow field (LIC) is the height. | `0.5 + N·L` plus `k_spec (N·L)^k_shin`. High-frequency noise without specular reads as brush marks; low-frequency noise with specular reads as varnish. | Real-time on mobile. No stroke edges. | [PDF](https://diglib7.eg.org/bitstream/handle/10.2312/exp20151188/149-158.pdf?sequence=1) |
| **IMPaSTo** (Baxter, Wendt, Lin 2004) | Per-pixel paint volume and pigment, layered. Ridges come from "squish": velocity `v = ½·v_brush − c∇p` (p = brush penetration), advected conservatively, so paint pushed out of the footprint piles at the edges. Transfer per cell is one-way (deposit or pick up), 0.1 of the source, capped. The loaded start is the brush's own volume running down. | Bump mapping plus Blinn-Phong on Kubelka-Munk colour (8 wavelengths). | About 520,000 cells/s for large brushes, much of it pass overhead. Figs 17–18 are convincing thick paint at large scale (`papers/impasto2004_p12_fig17_18_paint_examples.png`). | [PDF](https://gamma.cs.unc.edu/IMPASTO/publications/Baxter-IMPaSTo_Print-NPAR04.pdf) |
| **Chu, Baxter, Wei, Govindaraju 2010** | Ridge and bump textures modulate deposit; no displaced volume. A canvas snapshot buffer stops a brush from picking up paint it just laid; a pickup map under the brush avoids blur. Names smearing behaviour that gives broken-colour streaks. | — | Read in round 3. | [PDF](https://microsoft.com/en-us/research/wp-content/uploads/2010/06/PaintModel_NPAR_2010.pdf) |
| **dAb** (Baxter et al. 2001) | Deformable 3D brush, bidirectional transfer, a canvas texture with wet and dry layers. | — | Not fetched (neither round could get the PDF). | — |
| **Wetbrush** | See Tools. | | | |
| **RealBrush** (Lu, Barnes, DiVerdi, Finkelstein, SIGGRAPH 2013) | Data-driven: 2D photos of real strokes. A matched exemplar is warped to the path, then patch synthesis with graph cuts and gradient-domain blending. Smudge and smear use libraries of overlap photos. No height: light is baked into the photos. | Baked. The paper names inconsistent lighting between exemplars as a limitation. | Seconds per stroke. Real by construction, shown at large size. | [PDF](https://gfx.cs.princeton.edu/pubs/Lu_2013_RPW/Lu_2013_RPW.pdf) |
| **Zeng et al. 2009 / Lin et al. 2013** | Over 800 artist strokes made in Painter, each with colour, alpha, height and control points. Composition and lighting rules not stated in what we could read. | — | Offline. | [Lin 2013](https://idm.pku.edu.cn/__local/3/41/2E/93D342BEB389056017219FF19AF_2D3F0859_F1847.pdf), [patent](https://patents.justia.com/patent/20120133664) |
| **Neural Brushstroke Engine** (Shugrina et al. 2022) | A GAN of brush styles from about 200 images. | Lighting claims not confirmed. | Nothing usable here. Learned stroke renderers (Learning to Paint, Stylized Neural Painting, Paint Transformer) draw flat or texture-mapped strokes and say nothing about relief. | [project](https://research.nvidia.com/labs/toronto-ai/brushstroke_engine) |
| **Stuyck et al., real-time oil on mobile** | Shallow-water sim with up to 4 pigment layers per cell. | Image-based diffuse, Torrance-Sparrow specular. | 1024×768 at 46 FPS: an interactive canvas, not 13k strokes in one go. | [PDF](https://tuurstuyck.github.io/assets/oilpaint_low_res.pdf) |

## Which cues make a stroke read as paint

There is no perception study of impasto. The evidence is indirect:
- **Specular highlights are read as shape** (Fleming, Torralba, Adelson 2004, [JOV](https://persci.mit.edu/pub_abstracts/Fleming_jov-4-9-10.html)). Highlights that do not line up with the diffuse shading are less likely to be seen as gloss ([PMC4014396](https://pmc.ncbi.nlm.nih.gov/articles/PMC4014396)). So specular has to come from the same height as the diffuse term, which a shared field gives for free.
- **Painterly stylisation lowers perceived gloss, and bristle bump mapping lowers it further** (Bousseau et al. 2013, [PDF](https://cseweb.ucsd.edu/~ravir/npr_materials.pdf)). Few coherent glints on crests read better than many small ones. Round 3's crest mask already points this way.
- **Practitioners** (Krita template author, [thread](https://krita-artists.org/t/alpha-bumpmap-impasto-template/37191)) say the real look comes from uneven thickness built up over strokes, and from weave showing in thin paint. Painter warns that strong Shine looks metallic. aibrush's notes say default-strength relief on thin paint reads as "plaster", and that a thinning fade reads as "a sticker" (`research/aibrush/README.md`).

Ranking for our case, judged from the reference, the tools and the experiment:
1. **One consistent light on one shared height**, giving light and dark lines where strokes overlap. Every tool does it; the experiment and the reference both show it.
2. **Colour inside the stroke**: fine streaks plus colour pulled from underneath (Rebelle, Krita smudge, Procreate Pull, IMPaSTo pickup, experiment E). This is the broken-colour cue of the genre.
3. **The stroke silhouette**: blunt, slightly torn flat-brush ends in the reference; loaded blobs in van Gogh.
4. **Edge ridges and specular glints on crests.** They matter at 3× and in thick van Gogh strokes. At 1:1 in the reference they are faint.
5. **Canvas weave in thin paint.** Not visible in the reference.

## The squeezed-out edge and the loaded start

- **IMPaSTo** builds both from volume. The brush pushes paint out of its footprint (squish), which piles at the edges. The loaded start is the brush's volume running down along the stroke.
- **aibrush** gets the start from release per step, which grows with pressure and with slowness. A heavy press flattens the stroke and pushes the surplus sideways.
- **Krita** bakes rims into the lit tip (phong-bumped tips).
- **Painter, Rebelle**: dab depth profiles. No documentation of how they shape the rim.
- **Our options.** Without reading the canvas, the rim is a closed-form bead in the stroke's own height function, as round 3 has. In a shared field, the scrape rule removes height under the stroke. A lip term just outside the silhouette (variant D, round 3's "v2 lip") gives the shoved ridge. Its height comes from the stroke's own height, not the true scraped volume. The difference from C is small at 1:1.
- **The start blob** stays a term in the height function. The reference's dabs end blunt, so blob strength should be a per-mark choice, not a constant.

## How digital artists make this style

- The genre is mostly made in **Procreate**, with oil and impasto brush packs ("The Perfect Oils" by Eldar Zakirov, 87 brushes including 19 impasto; Oil Max; "Van Gogh style" packs, e.g. [Design Cuts](https://www.designcuts.com/product/vincent-van-gogh-style-procreate-oil-pack/)). Also used: **Rebelle** dabber, rake and knife brushes, and **Krita** smudge brushes plus a bump-mapped clone layer. No named artist states the recipe for the reference image.
- **How the brushes are built.** A stamp shape and a grain texture, with light and dark often baked into the stamp image. This is confirmed for Krita's lightness-map tips; for Procreate packs it is likely but unconfirmed. Wet mix (Pull, Charge) gives the streaks of picked-up colour. Some packs add a post-pass emboss on the flattened picture, which is a shared height lit once, built from luminance.
- **Reading the reference itself** (`ref-crops-4x.png`). Short flat-brush dabs about 15–25 px wide. Ends are blunt, with a few torn bristle tips. Each dab has fine streaks at ±5–8% lightness. There is little visible specular. Where white dabs overlap, there are thin grey outline lines, the shared-height cue. Colour is broken mainly by many separate dabs; a few have a second colour streaked in.

## Candidates and cost

S is a few days in the prototype, M about a week, L more than a week. Files are under `canvas-loop/src/`.

| # | Technique | What it buys against the reference | Cost | Files |
|---|---|---|---|---|
| 1 | **Shared height per tile, scrape blend, lit once** | Overlap lines, consistent light, height on height, the plough lip. It also moves lighting out of the strip shader, which removes round 3's 4 subsamples. | L | `gpu/shader-mark.ts`, `gpu/mark-atlas.ts` (a height output per slot), `gpu/atlas.ts`, `gpu/pool.ts` (add `rgba16float`), `gpu/pipelines.ts`, `gpu/draws.ts`, `gpu/shader-draw.ts`, `gpu/frame.ts` (two targets), new `gpu/paint-light.ts` (the lighting pass), `gpu/place-pictures.ts` and `gpu/rasters.ts` (tile apron) |
| 2 | **Pickup colour chosen on the CPU** | Broken colour inside strokes, wet-on-wet drag | M | new `scene/brush/pickup.ts`, `scene/brush/expand.ts` (cache key), `gpu/brush-pack.ts` (record word), `gpu/shader-mark.ts` |
| 3 | **Retune toward the reference**: relief 0.2–0.4, blunt flat-brush ends, finer streak tone, per-mark blob | Silhouette and amplitude | S | `gpu/shader-mark.ts`, `gpu/shader-bristle.ts`, the `oil` preset |
| 4 | **Per-stroke contact shadow**: a soft 1 px dark fringe outside the mark on the side away from the light, drawn into its own slot | A cheap stand-in for the overlap lines without a shared field. Wrong where the stroke lies on bare ground. | S | `gpu/shader-mark.ts`, `gpu/brush-reach.ts` (one more pixel of reach) |
| 5 | Exemplar height stamps (a few small height tiles warped along the path) | Lumpier bodies at 30 px and above. Nothing visible at 10–20 px (experiment F). | M | `gpu/shader-mark.ts`, an asset loader. Assets: 4–8 tiles of 64×128 r8, generated by a script (no licence question). Krita's bundled tips are another option, but their licence is unverified. |
| 6 | GPU pickup by snapshot (copy the tile between draw batches, later batches read it) | True pickup at batch granularity | L | `gpu/draws.ts`, `gpu/frame.ts`. It breaks today's single-pass draw batching. |
| 7 | Simulation (IMPaSTo, Wetbrush) | The most physical result | far beyond L | Rejected: per-pass overhead and particle counts do not fit 13,000 strokes in under a second. |
| 8 | Data-driven synthesis (RealBrush) | Real by construction at large size | L | Rejected: seconds per stroke, and baked, inconsistent lighting. |

## Recommendation

1. **Next prototype: candidates 1 + 2 + 3 together.** A shared height lit once, pickup chosen on the CPU, and the retune to the reference. Candidate 1 is the one change that every successful tool shares and that per-stroke lighting cannot copy. The experiment shows it supplies the overlap lines the reference has. Candidate 2 is the next largest visible gain. Candidate 3 is needed whatever the lighting, because round 3 was tuned against van Gogh close-ups, not the reference.
2. **Runner-up: candidates 3 + 4**, staying per-stroke. Cost S, and no new pass or target format. It gets the amplitude, the ends and an approximation of the overlap lines. It cannot get height on height or consistent glints across strokes. Prototype it first, as a one-day control, if the boxholder wants to see the cheap version before paying for L.
3. **Not now:** exemplar stamps (no gain at our sizes), GPU pickup, simulation, data-driven synthesis.

The hypothesis holds in its lighting half. It needs two changes. First, the height must be composited with scrape (or over), not added. Second, the relief must be lower than round 3's, because the reference's look comes from the overlap lines, not the depth of the relief. "Colour canvas read by each stroke" is not needed: pickup can be chosen before drawing.

### Design sketch for the next prototype

**Data per stroke.** The existing bristle stroke record, plus:
- `under` (packed rgba8): the colour the stroke picks up;
- `pickup` (0..1): how much it picks up;
- `keep` (0..1): how much underlying height survives under the stroke. Default 0.35, as in experiment C.

The relief strength and the height function are as in round 3, rescaled to 0.2–0.4.

**Pickup selection** (CPU, at lowering, in `scene/brush/pickup.ts`). Walk a picture's brushed marks in draw order and insert each into a uniform grid of 32 px cells. For stroke i, look up the cell of its start point. Take the latest earlier mark whose centre line passes within its half width of that point, using a polyline distance test, not the box. That mark's base colour is `under`; no hit means no pickup. This is a pure function of the scene, so it is deterministic, costs a few milliseconds for 13,000 strokes, and must enter the expansion cache key beside the paint (`bakesColour`, `expand.ts`). It approximates "the colour under the start" by "the top stroke under the start". Smudge and wet marks already read real pixels and stay as they are.

**Mark atlas pass.**
- The strip fragment shader writes two targets into the mark's slot:
  - colour, `rgba8unorm`, unlit: base colour × streak tone, mixed toward `under` by `pickup × furrow depth × (1 − t)`;
  - height, `rgba16float`, premultiplied: `(a·h, 0, 0, a)`.
- Strips inside one mark agree on h (one function), so plain "over" within a slot is correct.
- No lighting, no gradient and no subsamples in this shader. That should bring the strip time back toward round 2's 75 ms or lower (estimate, unmeasured).
- Atlas pages gain a parallel `rgba16float` page set. `pool.ts` gets the format, and `atlas.ts` pairs the pages.

**Draw pass into a picture tile.**
- For a picture that holds relief strokes, the tile's render pass has two colour attachments: the colour tile (`rgba8unorm`, unchanged blending) and a transient height tile (`rgba16float`).
- A relief mark's draw (src 3/4) outputs `(a·h, 0, 0, a·(1 − keep))` to the height target. The blend is `src: one, dst: one-minus-src-alpha` on colour and alpha. That gives exactly the scrape rule `H' = a·h + H·(1 − a·(1 − keep))` in fixed function, with no read of the target.
- Every other draw (shapes, text, layers, non-relief marks) outputs `(0, 0, 0, a)`, which flattens the height under it to 0, as flat paint should. Erase writes `(0, 0, 0, a)` too.
- Pictures without relief strokes keep the single-target pipelines, so their pixels are untouched. `pipelines.ts` builds a two-target set beside the current one.
- Height stays bounded below `h_max / (1 − keep)`, about 1.5 × h_max. At up to 30 px that is well inside f16 precision.

**Lighting pass.**
- After the tile's draws, one full-tile pass (new `paint-light.ts`) reads the colour tile and the height tile and writes the lit colour back into the kept tile.
- Normal from a 3×3 Sobel of H in device pixels.
- Shading as aibrush's matte term: `(n·L)/L_z`, blended toward 1 by the relief strength, floor 0.05.
- Blinn-Phong specular, exponent about 40, with the flat surface's own highlight subtracted, so flat paint is unchanged. Optionally gated by local convexity (H above its 5 px blur), which keeps glints on crests.
- The light is fixed, from the upper left, `normalize(−0.5, −0.6, 0.62)`, as now.
- Cost: one fragment per tile pixel, about 1 M pixels for the night demo, about a millisecond (estimate).

**Tile seams.** The Sobel needs one pixel beyond the tile. The height and colour targets are drawn over the tile rectangle padded by 2 px. The draw for a tile already depends only on version, transform, ratio and tile (`rasters.ts`). The padded border therefore equals what the neighbour tile draws there, and lighting at the seam matches byte for byte. The lit result is cropped to the tile.

**Determinism.**
- Fixed-function blending in draw order, on one device, gives the same bytes each run. This is the same guarantee the colour tiles rely on today.
- Pickup is a pure CPU function of the scene.
- No new random state: new channels go through `rand1` on the stroke seed, as the plan requires.

**Caching.**
- Only the lit colour tile is kept. The height tile is transient (pooled), so kept-tile memory is unchanged.
- A picture holding relief strokes is still a kept tile. It does not become a lit group and does not hit the `lower.ts:286` re-lower cost the plan feared, because the light is fixed and baked when the tile is drawn.
- Pictures that read their surroundings go through the same two-target path as one whole layer.
- Scene-lamp lighting of paint stays a follow-up.

**What to measure in the prototype.**
- The night demo at 1:1 and 3× beside `ref-crops-4x.png`.
- Overlap lines visible in the lamp burst.
- GPU time against round 3's 215 ms. The target is below round 2's 150 ms, from dropping the subsamples.
- Seams: render the demo with a tile boundary through it and run `cli diff` against a single-layer render.
- A second frame still redraws nothing.

**Plan impact.** This revises Track 2 of `canvas-loop-oil-paint-effects.md`. Relief moves from "baked per stroke" to "height per tile, lit at the tile". The plan's "Could this be simpler?" objection to a shared height field rested on lit groups re-lowering every frame. A fixed-light pass at tile time avoids that. Track 1 (paint body) is unchanged apart from the blunt-end retune.

## Dispositions

| Idea | Disposition | Where it lands |
|---|---|---|
| Shared height, scrape blend, lit once per tile (Hertzmann; Painter; Krita) | Adopt, next prototype | Plan Track 2 rewrite |
| CPU-chosen pickup colour (Procreate Pull, Krita dulling, IMPaSTo pickup, in our own form) | Adapt, next prototype | New Track 1 item |
| Retune to the reference: low relief, blunt ends | Adopt | `oil` preset, `shader-bristle.ts` |
| Per-stroke contact shadow | Later: fallback only | — |
| Exemplar height stamps | Later: revisit for strokes of 30 px and above | — |
| Hertzmann order offset | Reject: looks like paper cutouts, and its height grows without bound | — |
| Additive height | Reject: hidden strokes show through (Hertzmann, experiment B) | — |
| Simulation (IMPaSTo, Wetbrush), RealBrush synthesis | Reject for cost | — |

aibrush (AGPL) is cited for ideas only: the matte term and the flat-highlight subtraction are described in `research/aibrush/README.md` in our own words. If the next prototype lands, `ACKNOWLEDGEMENTS.md` gains entries for Hertzmann 2002 and aibrush.

## Files

- `scratch/oil-research/sheet.png`: reference sheet. Rows: the boxholder's reference beside round 3; van Gogh, Rebelle, Krita; Krita's baked tip and experiments A, D, E; Hertzmann, IMPaSTo, ArtRage / Fresh Paint / Wetbrush, experiment G. Built by `make-sheet.py` and `make-papers-row.py`.
- `scratch/oil-research/ref-crops-4x.png`: the boxholder's reference at 4×.
- `scratch/oil-research/exp/`: `dabs.py`, outputs and sheets.
- `scratch/oil-research/tools/`, `papers/`, `cues/`, `style/`: downloaded images, each with `SOURCES.md`. Extracted paper text is in `pdfs/`.
