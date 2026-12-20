# Illustration and animation research

Study names and paths marked local refer to an optional experiments
workspace. Use the test descriptions to build new examples in a fresh
checkout. The [measurement log](../EXPERIMENTS.md) records the results.


A working queue for Dapple. Start here when choosing a study. Each entry has
a stable ID so a run, a review and a later decision can refer to the same
question. The order and proposed tests are the agent's suggestions, open to
revision. [D5a Dialogue portraits](depth.md#d5a) records the voiced study and a follow-up on retiming.

[Technique decisions](techniques.md) track what to use, what failed and
what remains untried. [Credits](credits.md) separate reused material from
reading leads. Check both when starting a study. The queue below tracks
questions, which can remain open after a tool has been adopted.

**Preliminary findings** · [D4f The Return](depth.md#d4f) shows why a
sleeve can pass coverage checks and still look too wide. The same study
separates landing contact from the harder question of convincing flight.

## Choose a goal

| Goal | What we have evidence for | Next comparison |
| --- | --- | --- |
| [Small, expressive drawings](pixels.md) | A bigger grid recovered details in the tea studies. The earlier workflow comparison varied both design and pose. | [P1](pixels.md#p1) · Can a handle stay open at 24 pixels when the source stays fixed? |
| [Depth without a paper doll](depth.md) | Projected surfaces and reach solvers work in several figures. | [D1](depth.md#d1) · Does a spatial arm improve a reach toward us over a well-drawn planar one? |
| [Acting and control](motion.md) | We can vary gait, predict landings and attach props. | [M1](motion.md#m1) · Can people tell which pot is heavy? |
| [Rich, readable places](places.md) | We can draw detailed sets and move characters through them. | [E2](places.md#e2) · Can branch structure survive a change in scale? |
| [Drawing with references and reviewing results](process.md) | We can extract art, reconstruct characters and compare rendered poses. | [R1](process.md#r1) · When does a generated pose help a programmable character? |
| [Reader understanding](audience.md) | A worksheet tracks what each route has established and what a reader may still wonder. | [S4](audience.md) · Which clues survive a detour or a change of scale? |

## First pass through the queue

My proposed order is **P1 → D1 → M1**. These reuse the mouse and teapot
from the [original synthesis](../history/2026-12-17-illustration/README.md).
They separate three explanations for an unreadable lift. The drawing may
lose the handle, the pose may hide the grip, or the timing may fail to
convey effort. Keep the same design across studies. Change one of those
things at a time. Each study can also run independently.

1. Start with the smallest object. Save the three pot poses, the palette
   and the disputed pixels. If no 24-pixel version works, keep that result
   and use a larger pot in the depth test.
2. Compare the two reaches at a size where both grips are legible. Save
   the same contact frames in flat color and pixels. If depth buys nothing,
   use the simpler reach for the weight test.
3. Compare performances with the same drawing. Then go back to the small
   grid to see which differences survived. Save one short loop someone
   can judge without opening the rig.
4. Review the three decisions together. Take **E1** next for an independent
   subject, or **R1** if source art was the limiting factor. Record the
   reason for changing course.

## Browse all studies

| Area | Studies |
| --- | --- |
| Pixels | [P1 Teapot](pixels.md#p1) · [P2 Travel](pixels.md#p2) · [P3 Sprite redraw](pixels.md#p3) · [P4 Exposure](pixels.md#p4) |
| Depth | [D1 Foreshortening](depth.md#d1) · [D2 IK and fingers](depth.md#d2) · [D3 Skin](depth.md#d3) · [D4 Cloth](depth.md#d4) · [D4a Windward](depth.md#d4a) · [D4b Walking](depth.md#d4b) · [D4c Laundry](depth.md#d4c) · [D4d Containment](depth.md#d4d) · [D4e Elbow](depth.md#d4e) · [D4f The Return](depth.md#d4f) · [D5 Head turns](depth.md#d5) · [D5a Portraits](depth.md#d5a) · [D5b Hair](depth.md#d5b) · [D6 Performance and edges](depth.md#d6) |
| Motion | [M1 Weight](motion.md#m1) · [M2 Gaits](motion.md#m2) · [M3 Landing](motion.md#m3) · [M4 Attention](motion.md#m4) · [M5 Handoff](motion.md#m5) |
| Places | [E1 Lighting](places.md#e1) · [E1a Lamplight](places.md#e1a) · [E1b Pixel materials](places.md#e1b) · [E2 Botany](places.md#e2) · [E3 Side-scroller](places.md#e3) · [E4 Buildings](places.md#e4) |
| Process | [R1 Generated corrections](process.md#r1) · [R2 Paper art](process.md#r2) · [R3 Review sampling](process.md#r3) · [R4 Codapple](process.md#r4) · [R5 Print](process.md#r5) |

## How to run one study

- **Ready** means a comparison can start now. **Waiting** names missing
  evidence or material. **Parked** names a condition for reopening it.
  Change the selected heading to **Active** and link the working directory.
  Use **Decided** only for the question actually answered.
- Before drawing, state the visible difference you predict and what
  would make you drop the idea. Save the baseline, camera, scale, seed,
  timing and inputs that matter. Keep study files under
  local experiments directory. Follow the [render loop](../AGENTS.md).
- Show alternatives under neutral labels before explaining the technique.
  Look at the actual display size and motion first. Use aligned stills,
  silhouettes or a measurement to investigate a specific discrepancy.
  Keep aesthetic judgments separate from measured errors.
- Append each measured run to [EXPERIMENTS.md](../EXPERIMENTS.md), including
  failed attempts. Update the entry here with the result link, remaining
  uncertainty and next decision. If inconclusive, identify the confound
  and put the revised test back in the queue. Preserve the old run.
- A useful technique can stay in a figure. When a second drawing needs
  the same operation, compare the two implementations before proposing
  a shared helper. Put durable author guidance in [for-agents](../for-agents/README.md)
  or the [manual source](../facts/PRODUCE.md).

### Copy into the experiment log

    ## YYYY-MM-DD — ID · short question
    Prediction and alternative
    Baseline, single change, controls and reproduction command
    Evidence to open, scale and moments to inspect
    What viewers saw, then what was measured
    Limitations, decision, next ID and where the code went

## Where the earlier work went

- [Supplied brief](../history/2026-12-17-illustration/2026-12-17-original-brief.md)
  and [motion audit](../history/2026-12-17-illustration/2026-12-17-motion.md)
  → D1–D6, M1–M5 and R1. The audit predates the body helpers.
- [Pixel notes](../history/2026-12-17-illustration/2026-12-17-pixels.md)
  → P1–P4, E1–E4 and R1.
- [Tufte notes](../history/2026-12-17-illustration/2026-12-17-tufte.md)
  → E3, E4, R3 and the review method above.
- Figure studies (local figure-study/README.md) and the
  [character guide](../for-agents/character-animation.md) cover the
  working examples. Some assets and generated pages are local only.
  Check availability before promising a reproduction.
- [Music](../history/2026-12-16-codapple-music/README.md) has a separate
  design brief. This queue covers visual work.
- [Timing pictures to music](music-visuals.md) covers offline cues, live estimates and the next listening tests MV1–MV3.
- [Telling a story in pictures](storytelling.md) has fiction readings and reader tests S1–S3 for voice, cause and changes of scale.
