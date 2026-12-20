# Illustration and animation credits

This register follows the [technique decisions](techniques.md). It collects
the evidence in the study notes as of December 18, 2026. These are different
kinds of credit. Studying a reference does not imply use of its code or art.
Keep attribution with any distributed material as well as here.

## Material and code used

- `credit:100style` — [100STYLE](https://www.ianxmason.com/100style/) by Ian Mason,
  Sebastian Starke and Taku Komura, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  [Dapple's cycles](../src/core/movements.ts) excerpt Neutral_FW, Neutral_BW
  and Depressed_FW starting at frames 465, 530 and 647. The processing
  aligns steps, averages repeated motion, rotates and resamples joints to
  40 phases in millimeters. Local running work also used Neutral_FR.
  Preserve the authors, source, license and change description with derivatives.
- `credit:cmu` — [CMU Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/),
  supported by NSF EIA-0196217. Local comparison of ASF/AMC takes,
  including 133_11 and 03_01, decoded using the
  [Acclaim format notes](https://graphics.cs.cmu.edu/nsp/course/cs229/info/ACCLAIMdef.html).
  The local figure study keeps take IDs in capture.js. These recordings
  are distinct from the three 100STYLE cycles above.
- `credit:rumpus` — The separate Rumpus project supplied the cutout,
  cleanup, registration and pose workflow. Dapple's [adaptation](../for-agents/hand-drawn-animation.md)
  is self-contained. The exact source revision is unrecorded. Do not infer
  a revision from a later checkout.
- `credit:portraits` — The Night Watch audition used the macOS Samantha and
  Daniel voices and ffmpeg. The timed cues were aligned by hand. Keep those
  recordings local and check terms before distributing audio.
- `credit:generated` — Generated reference images informed the tea sprites,
  Arthur and the lighthouse portrait comparisons. Some experiments sample
  the generated pixels directly. The playable drawings also include
  separately authored shapes. See the [measurement record](../EXPERIMENTS.md)
  and local tea-study, arthur and portrait-study folders. **Incomplete**
  per-image provenance. The original model versions, prompts and inputs
  are not consistently recorded. Keep these assets local until identified.
- `credit:dapple` — Project-authored implementation or trial. This is a
  provenance label for the drawing or test, not a priority claim about
  the underlying mathematics. Earlier local rig and projection studies
  used [Three.js](https://threejs.org/) 0.180.0 as a development tool.
  The Return uses Dapple reach and visible inks with Canvas 2D. Its
  shapes, motion and soundless performance were authored in code without
  external artwork, motion recordings or generated images.

## Influences and reading leads

- `credit:pixelcore` — xikhar's [Pixelcore surface notes](https://github.com/xikhar/pixelcore/blob/main/skills/pixelcore/references/surfaces.md)
  and [character guide](https://github.com/xikhar/pixelcore/blob/main/skills/pixelcore/references/characters.md).
  The [original pixel notes](../history/2026-12-17-illustration/2026-12-17-pixels.md)
  credit the surface painter as inspiration for storing local surface direction.
- `credit:emberwick` — [Mopan's article](https://mopan.ai/blog/how-to-make-real-pixel-art-games-with-ai)
  and [discussion](https://news.ycombinator.com/item?id=50849320) led to
  [Emberwick by xikhar](https://github.com/xikhar/emberwick-demo/blob/main/index.html).
  The reference points are the moss, foliage placement and separate pose,
  sculpt and cloak treatments. These are examples to examine.
- `credit:hietala` — [Jonas Hietala's pixel building study](https://www.jonashietala.se/blog/2026/12/14/pixel_art_for_an_incompetent_artist/)
  and [discussion](https://news.ycombinator.com/item?id=50890124).
  A lead for editable families of buildings.
- `credit:tufte` — Edward Tufte, [Envisioning Information](https://www.edwardtufte.com/book/envisioning-information/).
  Small multiples, layering and separation, micro/macro design. The
  [applications to Dapple](../history/2026-12-17-illustration/2026-12-17-tufte.md)
  are the agent's extrapolations.
- `credit:psd` — Lewis, Cordner and Fong, [Pose Space Deformation](https://www.researchgate.net/publication/220720724_Pose_Space_Deformation_A_Unified_Approach_to_Shape_Interpolation_and_Skeleton-Driven_Deformation).
  Reading lead for pose-dependent shape corrections.
- `credit:arap` — Igarashi, Moscovich and Hughes, [As-Rigid-As-Possible Shape Manipulation](https://www-ui.is.s.u-tokyo.ac.jp/~takeo/research/rigid/).
  Reading lead for constrained changes to a drawn patch.
- `credit:pbd` — Müller and colleagues, [Position Based Dynamics](https://www.sciencedirect.com/science/article/pii/S1047320307000065).
  Reading lead for constrained cloth motion.
- `credit:controlnet` — Zhang, Rao and Agrawala, [Adding Conditional Control to Text-to-Image Diffusion Models](https://arxiv.org/abs/2302.05543).
  A reference for pose guidance. No use of this specific model is established.
- `credit:studio` — [acatovic/ai-game-studio](https://github.com/acatovic/ai-game-studio)
  was a suggested reference for Arthur. The retained notes do not establish
  a particular technique or asset taken from it.

## Flight

- `credit:wingfold` — Stowers et al., [pigeon wing morphing, Fig. 2](https://pmc.ncbi.nlm.nih.gov/articles/PMC5582118/). Joint arrangement and out-of-plane folding. No falcon joint measurements inferred.
- `credit:perching` — KleinHeerenbrink, France, Brighton and Taylor, [Optimization of avian perching manoeuvres](https://pmc.ncbi.nlm.nih.gov/articles/PMC9259480/), Supplementary Video 1. Second approach of a Harris’ hawk, viewed frame by frame for braking and balance. Reference only.

## Hair

- `credit:hair-volume` — Kelly Ward et al., [Simulating Rapunzel’s Hair in Disney’s Tangled](https://media.disneyanimation.com/uploads/production/publication_asset/56/asset/rapzHairSim.pdf). Sparse guides and support between neighboring curves near the head.
- `credit:hair-wind` — Marc Thyng et al., [The Art and Technology of Simulating Hair in Disney’s Moana](https://media.disneyanimation.com/uploads/production/publication_asset/167/asset/moanaHair_abstract1.pdf). Wind shielding and connections between curves. The study approximates shelter with a depth parameter.
- `credit:hair-drawing` — elzaza, [Everything you need to know about hair](https://tips.clip-studio.com/en-us/articles/10805). Place the hairline and block in grouped shapes before adding fine strands.
- `credit:night-tide-reference` — OpenAI imagegen edit of the original Night tide calm frame, December 18, 2026. Reference for the temple, flyaways and part. Local study only. No generated pixels in the animation.

## Development tools

- `credit:three` — [Three.js](https://threejs.org/), MIT. Local 3D experiment renderer and geometry utilities. Original scene assets and choreography.

## Place and historical graphics

- `credit:east-shore` — [Powderhorn atlas](../gallery/powderhorn-atlas-plate/about.md). © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Tree inventory from Minneapolis Park & Recreation Board and OSM. USGS 3DEP terrain. OpenAI imagegen supplied a winter print reference for the local study.
- `credit:two-winters` — Charles Joseph Minard's Russian campaign graphic inspired the comparison of strength and losses. Florence Nightingale's monthly returns via [HistData](https://vincentarelbundock.github.io/Rdatasets/doc/HistData/Nightingale.html) and [Rdatasets](https://vincentarelbundock.github.io/Rdatasets/csv/HistData/Nightingale.csv) supply the figures.
- `credit:photon` — NASA on [the Sun](https://science.nasa.gov/sun/facts/), [scattering](https://science.nasa.gov/ems/03_behaviors/) and [Earth’s energy budget](https://science.nasa.gov/earth/earth-observatory/climate-and-earths-energy-budget/). [Relativity FAQ](https://math.ucr.edu/home/baez/physics/Relativity/SpeedOfLight/headlights.html) on the absence of a photon rest frame. [Opsin activity and retinal](https://pmc.ncbi.nlm.nih.gov/articles/PMC3694563/) for the illustrated absorption event. The local page includes the calculation and additional sources.

## Music analysis

- `credit:music-timing` — [Beat This!](https://github.com/CPJKU/beat_this) by Francesco Foscarin, Jan Schlüter and Gerhard Widmer, final0 model. [FMP notebook on novelty](https://www.audiolabs-erlangen.de/resources/MIR/FMP/C4/C4S4_NoveltySegmentation.html), [librosa recurrence](https://librosa.org/doc/main/api/generated/librosa.segment.recurrence_matrix.html) and [EDM drop detection](https://archives.ismir.net/ismir2014/paper/000297.pdf) informed the comparisons.
- `credit:music-recordings` — [Memorize by ZiMPL](https://www.free-stock-music.com/zimpl-memorize.html) and [Dancefloor by Peyruis](https://www.free-stock-music.com/peyruis-dancefloor.html), free-stock-music.com, CC BY 3.0. [Beethoven's Fifth, first movement](https://commons.wikimedia.org/wiki/File:Ludwig_van_Beethoven_-_Symphonie_5_c-moll_-_1._Allegro_con_brio.ogg), Fulda Symphonic Orchestra, Simon Schindler, EFF Open Audio License v1. Recordings in the local player are unedited.

## Story and scale

- `credit:story-craft` — [Fiction readings and exercises](storytelling.md) link to Chekhov, Joyce, Le Guin, Saunders, Vonnegut, Stanton, Writing Excuses and Nieman Storyboard. [Dahlstrom](https://doi.org/10.1073/pnas.1320645111) on narrative and science communication. Craft references only.
- `credit:scale-models` — Kees Boeke’s [Cosmic View](https://ned.ipac.caltech.edu/level5/Boeke/Boeke_fore.html), the Eameses’ [Powers of Ten](https://www.eamesoffice.com/the-work/powers-of-ten/) and the [Exploratorium](https://annex.exploratorium.edu/ronh/solar_system/all_bodies.html) informed the zooms. [NASA solar dimensions](https://solarsystem.nasa.gov/sun-by-the-numbers/), [pupil range](https://bionumbers.hms.harvard.edu/bionumber.aspx?id=105349) and [UCF optics primer](https://photonics.creol.ucf.edu/wp-content/uploads/sites/4/2019/06/Basics_of_Spectroscopy_2008_CORD.pdf) for measurements.
