<!-- Historical record. Written by Astra 6.3 (gpt-6.3-astra) on 13 December 2026, against commit edf40d8. Kept verbatim; names and line numbers are those of that commit. -->

# Dapple documentation review — contents

Reviewed `main` at `edf40d8`, read-only. **The largest risks are misleading verification instructions, differences between browser and headless behavior, and documentation that promises more than the types or renderer guarantee.**

Most of today's SVG and regions migration is reflected correctly. I found one substantive disagreement between the published facts and the generated documentation, several stale descriptions of older behavior, and a number of independently reproducible counterexamples to the documentation.

## Coverage and verification

| Check | Result |
|---|---|
| Generated documentation | 30 Markdown files compared with 335 published facts from 29 YAML files |
| Public drawing API | All 48 distinct `View` members and 11 `Util` members checked |
| Helper subpaths | All seven, covering 88 runtime exports and 28 type exports |
| CLI | All 11 commands, 51 option entries and 39 distinct long flags checked against their parsers |
| Shipped examples | All 20 passed Dapple's sketch type checker |
| Markdown examples | 15 sampled with strict TypeScript, 12 passed, two had actual typing problems, one was a signature-only illustration |
| Documentation tests | 21 passed, one threshold-specific skip |
| Warnings | Reviewed the emitting code, suppression rules, reporting paths and suggested remedies |

I used in-memory TypeScript checks and recorder, hit-testing and helper probes. I did not render GPU frames, exercise a browser, or verify the deployed website. Browser and GPU findings below come from the current implementation. No repository files were changed.

Each numbered finding is counted once, under its primary category. Source paths beginning with `src/` are relative to the repository root.

---

## Highest-priority findings

### 1. A failed run can leave a previous run's transcript and pictures in place

**False statement.** `AGENTS.md:19–26`, `docs/contract.md:15–18`, `USING.md:74–78,106–115`, `src/headless/help.ts:17`.

These promise that each run empties its output directory first, errors appear in the transcript, and every run produces a checkpoint when enabled.

The actual behavior depends on where execution fails.

| Failure | Output |
|---|---|
| Sketch type error | Fresh error transcript, no checkpoint |
| Module import error | Previous output can remain |
| Invalid events JSON or event declaration | Previous output can remain |
| Invalid date or undeclared gesture | Previous output can remain |
| Error during recorded sketch execution | Recorder can write the error transcript and checkpoint |

**Evidence:** `src/headless/cli/main.ts:80–84,292–325`, `src/headless/tea-runtime/runner.ts:345–355`, `src/headless/recorder/frame-recorder.ts:263–270`.

The recorder removes the directory on its first write. Several failures happen before it exists. An agent faithfully following the documented loop could inspect entirely unrelated frames after a failure.

### 2. `--scene` can conceal a change to what the sketch draws

**False statement.** `CHANGELOG.md:61–71`, `docs/perf.md:111–122`, `facts/perf.yaml:190`, `USING.md:42–46`.

The changelog calls outlines complete and specifically promises that moving a point by `0.001` shows up. The performance guide describes them as recording what changes pixels.

I reproduced three counterexamples.

| Change | Outline | Independent observation |
|---|---|---|
| Nested squares, `fillRule` changed from `nonzero` to `evenodd` | Identical | Center hit changed from `"frame"` to `undefined` |
| Same squares used as a clip, `clipRule` changed | Identical | Center hit changed from `"frame"` to `undefined` |
| Three-point polygon, first x changed from `1` to `1.001` | Identical | Recorded coordinates differed |

**Evidence:** `src/scene/recorder/view.ts:169–174,250–254` attaches the winding rule. `src/scene/outline/parts.ts:10–16,33–36,65–73` omits it from the ordinary geometry description and hashes only longer point or command lists. Short lists print rounded coordinates.

This directly affects the verification of today's SVG changes. An empty outline diff cannot establish unchanged rendering.

### 3. The default live page can disappear on the next ordinary run

**Missing behavior.** `src/headless/help.ts:38–44`, `AGENTS.md:40–44`, `USING.md:410`.

Outside the monorepo, `cli page` without `--out` writes to the package's `out/pages/<name>.html`. A subsequent default `cli run` from the repository root clears `out`, including that page.

**Evidence:** `src/browser/page-build.ts:82–85,109,117–119`, `src/headless/cli/main.ts:286`, `src/headless/recorder/frame-recorder.ts:263–270`.

The monorepo exception is documented. The standalone default and its interaction with `run` are missing.

### 4. React drops the sketch's `activity` export

**False statement.** `docs/input-messages.md:100–117`, `USING.md:350–353`.

The activity documentation says a handled input or parameter change causes the runtime to attach the result of `activity(model)` to the host event. That describes the underlying runtime, but the React wrapper loses the export before the runtime sees it.

**Evidence:** `src/react/SketchFigure/figure/view.tsx:117–129,193,263` reconstructs the module without `activity`. Compare `src/browser/coerce-module.ts:29`, `src/browser/runtime/engine.ts:96` and `src/core/activity.ts:68–75`.

This particularly matters for agents using headless activity transcripts to predict what a React host will receive.

### 5. Invisible drawings can still receive pointer hits

**Missing behavior.** `docs/input-hits.md:28–44`, `docs/draw-layout.md:25–30`.

The hit guide teaches a paint-based model. It needs several important exceptions.

- An empty mask can hide a named drawing completely while leaving it hittable.
- Group opacity zero leaves hits active.
- A pixel picture uses its rectangle, including transparent pixels.
- Clips constrain hits. Mask artwork does not.
- Erasing placements are skipped.

I reproduced both the empty-mask and zero-opacity cases with the recorder and `hitTest`.

**Evidence:** `src/scene/hit/walk.ts:104–115,122–149`.

This affects hidden controls, fading objects, masked scenes and interaction during transitions.

### 6. The hit guide explicitly denies the new `v.clip` options

**Contradiction.** `docs/input-hits.md:48`, `facts/input-hits.yaml:98` versus `docs/draw-layout.md:29,38–42` and `CHANGELOG.md:8–13`.

The hit guide says `v.clip` and `v.mask` take no options.

**Evidence:** `src/core/tea.ts:393–394` declares the third `ClipOptions` argument. `src/scene/recorder/view.ts:250–254` consumes `clipRule`.

The restriction that matters for naming still holds. The third argument does not accept `name`.

### 7. The editor gives the wrong placement rule for self-sizing pictures

**Contradiction.** `src/core/tea.ts:403–404` versus `docs/start.md:115–119` and `docs/draw-pictures.md:32–41`.

The JSDoc says `place` puts a picture's top-left at `(x,y)`. The guides correctly describe placing the body's local origin there.

**Evidence:** `src/scene/recorder/picture-calls.ts:58–64`, `src/scene/layout-box.ts:95–98`, `src/scene/hit/walk.ts:104–115`.

For a circle centered at `(-15,-15)` with radius 10, placement at `(80,80)` gives a box starting at `(55,55)`. The distinction is central to designing reusable subjects for regions.

### 8. A documented and type-correct light can throw immediately

**False statement.** `docs/light.md:22–29`, `src/core/paint.ts:289–303`.

The call signature presents `at` as optional for every light. Both these expressions type-check.

```ts
v.light({ kind: "point" })
v.light({ kind: "spot" })
```

Both fail at recording time. Only a directional light can omit its position.

**Evidence:** `src/scene/recorder/light.ts:85–92,99–110`.

The same validator imposes a positive `reach`, a cone half-angle from `0.000001` through `180` degrees, and an exposure range of `-16` through `16` at line 79. These constraints are missing from the guide.

### 9. The exclusive import rules invalidate documented author workflows

**Contradiction.** `docs/start.md:18–24`, `docs/contract.md:85–87`, `facts/contract.yaml:53–58,233–235` versus `docs/draw-images.md:26–35` and `docs/references.md:89–93`.

There are two problems.

- The exclusive import list omits sibling image files, which lint permits.
- The part-map guide says the generated `partmap-data.ts` is a module a sketch imports. Its default directory and filename fail the documented sibling-helper import restriction.

**Evidence:** `src/eslint/plugin.ts:187–192`, `src/core/helper-modules.ts:24–32`, `src/headless/partmap/cut-pieces.ts:255,266`.

The second problem is specifically a lint and workflow incompatibility. A module resolving successfully through TypeScript would not establish lint compliance.

### 10. Regenerating the docs would reintroduce a stale controls claim

**Contradiction.** `facts/input-params.yaml:71–72` versus `docs/input-params.md:41–42`.

The fact says only `mountSketch` places inputs over the canvas. The generated guide says React and the playground also do.

**Evidence:** `src/react/SketchFigure/figure/view.tsx:264,292,301,379` and `src/browser/app/playground.ts:142,177–188` both manage the overlay.

The generated document is correct. **This was the only substantive disagreement I found between the published facts and their generated text.** Other differences I inspected were formatting or link transformations.

---

## Further false statements

### 11. On-canvas controls are described as moving and disappearing incorrectly

`README.md:158–162`, `docs/input-params.md:33–37`.

`v.control` uses absolute canvas coordinates. A surrounding `at` does not move it. When a control stops being placed, its overlay disappears, but its ordinary panel widget can return unless the parameter has `panel: false`.

**Evidence:** `src/core/tea.ts:416–418`, `src/scene/recorder/controls.ts:32–36`, `src/browser/controls/overlay.ts:197–205,284–290`. Compare the transformed HTML anchors at `src/scene/recorder/html.ts:143`.

### 12. Eased `progress` is not bounded to 0…1

`docs/motion.md:20–23`, `facts/motion.yaml:52`.

I measured `progress(0.5, span(0, 1), "out-back")` returning **1.0876975**. The input to the easing function is clamped. Its output can overshoot. `fade` can consequently become negative.

**Evidence:** `src/core/motion/span.ts:86–96`.

This matters when the result feeds an opacity or another validated numeric option.

### 13. `springStep` documents an ineffective option and an unconditional timestep

`docs/motion.md:42–55`, `facts/motion.yaml:90`.

The documented `velocity?` configuration is accepted but ignored by `springStep`. It uses `s.v`. I got identical results with configuration velocities of 0 and 100.

The assertion that one tick is always `1 / TICKS_PER_SECOND` also fails for a headless run with a different `--fps`. At 30 fps, the sketch's tick time advances by `1/30` second.

**Evidence:** `src/core/motion/spring.ts:158–162`, `src/core/motion/clock.ts:5`, `src/headless/tea-runtime/runner.ts:173`.

### 14. Gradient handles cannot go everywhere a color goes

`docs/draw-shapes.md:51–53,86–87`, `facts/draw-shapes.yaml:78`, `src/core/paint.ts:202–205`.

Three overlapping claims need correction.

- A gradient handle cannot be supplied to a string-only color field such as `Light.color`. My TypeScript probe produced TS2322.
- A wet brush rejects a gradient stroke at runtime.
- “A fill is always flat color” is inconsistent with gradient fills.

The JSDoc's statement that the engine constructs a real `CanvasGradient` is also obsolete.

**Evidence:** `src/core/paint.ts:198–199,295`, `src/scene/recorder/brush-style.ts:41–45`, `src/gpu/paint.ts:1–10,41`.

### 15. Layout boxes and column baselines have different semantics from the guide

`docs/draw-layout.md:50–52,86–89`, `src/core/tea.ts:375,379`.

An unpainted shape can reserve layout space. A mask's artwork does not determine the body's layout box. A column takes the first **available baseline**, which can belong to a later child when the first child is a shape.

**Evidence:** `src/scene/layout-box.ts:40–52,75–98`, `src/scene/recorder/flow.ts:43–65`.

This can explain unexpected gaps or baseline alignment even when no visible pixels occupy the reserved area.

### 16. Text fitting and bounds are overstated

`docs/draw-text.md:30,41–42,60`, `src/core/paint.ts:45,67`.

`fit` stops shrinking at the lesser of 4 pixels and the requested size. It can return overflowing text. The fit test precedes halo expansion. `TextBounds` describes the calculated layout and line boxes, despite the JSDoc calling it an ink box.

**Evidence:** `src/core/text/layout.ts:7,72–87,110–122`, `src/core/text/measure.ts:151–166`.

An agent using these measurements to guarantee containment can still get clipping.

### 17. The renderer descriptions disagree with the current browser and SVG implementations

`USING.md:10–14,41–42,59–63`, `docs/embed-html.md:21–32`, `src/headless/help.ts:27`.

- WebGPU is the default. The browser also has a live SVG renderer.
- SVG supports blur and paper effects. The blanket statement that effects are omitted is false.
- The brushed stroke is skipped, while its shape's fill can survive.
- `--tiles` disables meshes. Some pictures use whole raster layers.

**Evidence:** `src/browser/mount.ts:96,233,341`, `src/browser/scene/figure/start.ts:166–173`, `src/svg/lower.ts:79–83,237–241`, `src/svg/effects.ts:33–38`, `src/headless/scene/surface.ts:163`, `src/gpu/place-pictures.ts:132–152`.

`docs/perf.md:26–31` already describes the raster distinction accurately.

### 18. The determinism guarantees are broader than the enforcement

`docs/start.md:8–11`, `docs/contract.md:40–45`.

The guide says `Date` is disabled and presents the double-run byte comparison as part of enforcement generally.

The headless guard permits construction with explicit date arguments. It blocks ambient time sources, including argless construction. Ordinary `cli run` imports the module before the guarded execution and runs the sketch once. The repeated-run comparison belongs to the examples checker.

**Evidence:** `src/headless/tea-runtime/guards.ts:48–63`, `src/headless/tea-runtime/runner.ts:157–164`, `src/headless/cli/main.ts:292–308`, `src/headless/examples-check.ts:129–141`.

### 19. The documented lint rules are stronger than the enabled rules

`docs/start.md:59–61`, `docs/contract.md:29–31,84–93`.

The exhaustive-switch rule checks existing switches. It does not require authors to write one, and its configuration permits a default case on an exhaustive switch.

The recommended plugin has no two-parameter limit. The repository config exempts gallery sketches and GPU fixtures as well as examples.

**Evidence:** `src/eslint/plugin.ts:222–234`, `eslint.config.ts:36–41`. The README example at `README.md:103–105` itself uses a conditional expression.

An agent following the guide could add unnecessary suppression comments.

### 20. Engagement verdicts do not always get individual transcript lines

`docs/input-messages.md:121–140`.

HTML events participate in engagement checking, despite being absent from the enumerated list. Repeated unhandled inputs of the same kind and target path are folded into a summary.

**Evidence:** `src/headless/tea-runtime/runner.ts:235–251`, `src/core/engagement.ts:31–56`.

An agent counting printed `(unhandled)` lines will undercount actual misses.

### 21. Warning reporting is not uniform

`AGENTS.md:20–21`, `USING.md:106–115`, `CHANGELOG.md:73–81`.

Undeclared scripted keys produce warnings directly on stderr before the recorder starts. They do not enter the transcript's normal warning count. The examples checker checks them separately.

The stronger assertion that every warning names a fix also fails for several warning families. The detailed audit follows below.

**Evidence:** `src/headless/cli/main.ts:305`, `src/headless/cli/report.ts:14–22`, `src/headless/examples-check.ts:90–92`, `src/headless/keys-decl.ts:69–84`.

### 22. Strict typing does not guarantee that breaking changes are visible

`README.md:265–270`.

Today's degrees migration is a counterexample. Existing numeric angle expressions remain valid TypeScript. A previously intended quarter-turn expressed as `Math.PI / 2` silently becomes approximately 1.57 degrees.

**Evidence:** `CHANGELOG.md:18–29`, `src/core/paint.ts:168–172`, `src/core/tea.ts:342`, `src/core/rig.ts:18–21,31–33`.

This is especially consequential in documentation intended to guide automated migrations.

---

## Stale names, descriptions, units and references

| # | Location | Finding and evidence |
|---|---|---|
| 23 | `src/core/tea.ts:415–421` | Describes a native `<select>` over the canvas. Selects now use toggle rows with radio inputs. `src/browser/controls/overlay.ts:108,180–192`, `CHANGELOG.md:82–86`. |
| 24 | `src/headless/scene/faint.ts:82` | The warning recommends `gesture({ faint: true })`, which is not the API. `src/core/paint.ts:133–136` and `docs/perf.md:82–84` correctly use `gesture: { faint: true }`. |
| 25 | `docs/references.md:109–115`, `facts/references.yaml:169` | The posing example still uses amplitudes of `-0.5` and `0.25`. These now produce half-degree and quarter-degree movements. The values look like an unconverted radians example, though I cannot establish its original artistic intent. `src/core/rig.ts:18–21,31–33`. |
| 26 | `USING.md:246,259,262–264`, `docs/brush-strokes.md:91`, `facts/brush-strokes.yaml:147` | Orbit lacks a text parameter. Brushes lacks wet, smudge and taper-in. The shader example is missing from the examples table. `src/examples/orbit-tea.ts:9–15`, `src/examples/brushes-tea.ts:5–9`, `src/core/brush/presets.ts:112–124`, `src/browser/app/registry.ts:45`. |
| 27 | `src/exports/core.ts:1–3` | The package-root description promises scripted input-event types. `TeaScriptEvent` is exported through the headless subpath. Compare `src/exports/core.ts:8–13` with `src/exports/headless.ts:19–23`. |

### Migration checks that passed

I found no surviving author instructions that require removed `v.still`, sketch-level tile declarations, `triangle`, `ellipseGradient`, the per-frame tile cap, or post-pinch settling.

The current guides generally agree with the implementation on SVG path strings, the five computed path tags, `polyline`, default winding rules, `strokeMiterlimit` of 4, `"none"` paint, degree-based drawing angles, and image `preserveAspectRatio`. The old spellings in the changelog are useful migration history.

The site references I checked use `dappledraw.dev`, consistent with `site/html.ts:20` and `site/build.ts:104–109,153,161`. The documentation link checks passed. I did not make live HTTP requests against the deployed site.

---

## Missing public API and behavior

### 28. `Util` coverage is incomplete

`docs/contract.md:4,36–45`, `src/core/tea.ts:266–289`.

Every `View` member has some documentation. The weakest coverage is on `Util`.

- `u.log` is missing from the generated author guides, although the changelog and JSDoc mention it.
- `u.random` has three overloads, including scaled half-open ranges, with little explanation outside JSDoc.
- `randomChoice` rejects a selected `undefined` element even in a nonempty array. Its generic signature allows such arrays.

**Evidence:** `src/headless/tea-util.ts:40–62`, `src/browser/runtime/browser-util.ts:46–68`.

### 29. One helper value and 21 exported helper types are unnamed in the guides

`docs/helpers.md`, `docs/motion.md`, `docs/pixel-art.md`, `docs/regions.md`.

The one missing runtime export is **`WGSL_NOISE`**. The pixel guide describes the shader functions but never identifies the reusable exported source.

**Evidence:** `src/exports/pixel.ts:5`, `src/core/pixel.ts:79,112`, `docs/pixel-art.md:55–58`.

The following public type exports have no explicit identification in the author guides.

| Subpath | Unnamed types | Export source |
|---|---|---|
| `/motion` | `SeriesPart`, `Span`, `Cycle`, `WaveShape`, `Stop`, `Walk`, `WalkPose`, `SpringConfig`, `Keyframe`, `Emitter`, `PoseEase`, `PoseMove` | `src/exports/motion.ts:9–15` |
| `/geometry` | `FitCurveOptions`, `RigMatrix`, `RigPiece`, `RigPose` | `src/exports/geometry.ts:7–9` |
| `/color` | `Oklch` | `src/exports/color.ts:4` |
| `/creature` | `Foot`, `Gait` | `src/exports/creature.ts:4` |
| `/pixel` | `RampShaderOptions`, `RampSpec` | `src/exports/pixel.ts:5` |

Several of these already have reasonable descriptions of their shapes. The missing information is particularly useful when an agent needs a type annotation for a helper function or model field.

### 30. Some helper contracts omit information needed to use their results

`docs/helpers.md:23–25`, `docs/motion.md:25–29,76–86`.

- `twoBone` returns `{ joint, end, reached }`, including a constrained endpoint for unreachable targets. `src/core/geometry.ts:115–124`.
- `wave`, `zigzag` and `hop` phase values are measured in periods. This distinction matters after the degrees migration. `src/core/motion/wave.ts:36–68`.
- `emit` rejects a configuration based on its potential maximum live population immediately. A rate of 10,001 with life 1 fails even at time zero. A burst must be an integer from 1 through 10,000 and cannot have `stop`. `src/core/motion/emit.ts:93–105`.

### 31. Picture construction has undocumented validation constraints

`docs/draw-pictures.md:32–42,73–76`.

- A key must be a nonempty string.
- Explicit picture dimensions must both be present, finite and positive.
- Pixel dimensions must be integers from 1 through 4096 on each axis.
- The shared TypeScript options allow `paper` for pixels, but `recordPixels` does not use it.

**Evidence:** `src/scene/recorder/pictures.ts:330–340`, `src/scene/recorder/picture-calls.ts:85–112`.

The reserved region prefixes are correctly covered in `docs/regions.md:14–15`.

### 32. Scripted numeric parameters behave differently from browser controls

`USING.md:183–185`, `docs/input-params.md`.

The events parser validates that a numeric value is finite. It does not enforce the declared minimum, maximum or step. I verified that `999.4` passes for a parameter declared with range `0…10` and step `1`.

Browser validation clamps to the declared bounds. The imperative `setParam` also rejects values off an integer step.

**Evidence:** `src/headless/tea-events.ts:75–79`, `src/headless/tea-runtime/runner.ts:217–221`, `src/browser/param-validate.ts:28–33`, `src/browser/mount.ts:416–426`.

A successful scripted reproduction can therefore establish a state the browser interface cannot enter.

### 33. Keyboard declarations accept a restricted subset of named keys

`docs/embed-html.md:80–85`.

Exact `KeyboardEvent.key` values alone are insufficient. An array declaration must be nonempty. The validator accepts single characters and a fixed list of multicharacter keys. For example, `"Insert"` fails.

**Evidence:** `src/headless/keys-decl.ts:10–15,24–30,48–54`.

### 34. React's module identity list omits restart dependencies

`USING.md:317–333`.

Changing an `images`, `keys` or `gestures` reference can also rebuild the runtime. An inline declaration of any of these can cause repeated frame-zero resets even when `init`, `update`, `draw` and `params` remain stable.

**Evidence:** `src/react/SketchFigure/figure/view.tsx:193,263,318`.

### 35. Live SVG selection and its limitations are missing from the embedding contract

`docs/embed-html.md:21–32`, `USING.md:8–14`, `src/headless/help.ts:116`.

The imperative mount supports a renderer choice. Live pages support `?renderer=svg` and `?s=<sketch-key>`. `perf --renderer` accepts both `gpu` and `svg`, defaulting to GPU.

**Evidence:** `src/browser/mount.ts:96,233,341`, `src/browser/live-page.ts:41–62,104`, `src/headless/perf/args.ts:41,49,63`.

These options are particularly useful when isolating GPU versus SVG discrepancies.

### 36. Several CLI option semantics and defaults are missing

I found **no command entirely missing from the help table and no missing long flag name**. The gaps are in option behavior.

| Documentation | Missing information | Implementation |
|---|---|---|
| `src/headless/help.ts:18` | Events also include pinch, mousepath, HTML and `today` records | `src/headless/tea-events.ts:219–250`, `src/headless/events-file.ts` |
| `src/headless/help.ts:21`, `USING.md:201` | `--every 0` disables periodic capture while retaining other capture reasons | `src/headless/recorder/frame-recorder.ts:189–195` |
| `USING.md:67–72,99–103` | `run --zoom` uses logical canvas pixels. `cli zoom` and sheet cropping operate on existing PNG pixels. This matters at `--ratio 2` | `src/headless/recorder/zoom.ts:49–64`, `src/headless/cli/main.ts:112`, `src/headless/animation/sheet.ts:126–146` |
| `src/headless/help.ts:24,58` | Zoom rectangles require whole pixels, scale 1–16, maximum output side 2400 | `src/headless/recorder/zoom.ts:17–34` |
| `src/headless/help.ts:95–98`, `docs/references.md:86–101` | Part-map tolerance defaults to 60 and must be positive. Minimum area defaults to 40 and may be zero. Default destination is `<map>-parts` | `src/headless/partmap/cut-pieces.ts:51–52,237–240,255` |

### 37. Checkpoints capture unrelated sibling assets

`USING.md:74–80`.

The checkpoint description lists TypeScript files, events and rendered output. The implementation also copies every eligible image file in the sketch directory, including images the sketch never imports.

**Evidence:** `src/headless/checkpoint/save.ts:52–58`.

An author deciding where to keep reference photographs or unrelated assets needs to know this before collecting checkpoints.

### 38. Shader source and input restrictions are incomplete

`docs/effect-shader.md:27–36`.

The implementation also requires ASCII source, including comments, limits source to 16,384 characters, rejects directives and overrides, and requires numeric inputs to remain finite after conversion to `f32`.

**Evidence:** `src/scene/shader-source.ts:9,85,99–103,203`.

A typographic dash in a comment is enough to invalidate an otherwise valid shader.

### 39. HTML limits use different units and have additional constraints

`docs/html-layer.md:50–55`, `facts/html-layer.yaml:75`.

The documented 64 KB limit is implemented as 65,536 JavaScript string code units. Keys must have lengths 1–64, labels 1–80, and a button group must contain at least one item.

**Evidence:** `src/scene/recorder/html.ts:30–36,74–80,138–143`.

This affects multilingual Markdown and generated collections of buttons.

### 40. Sound validation and budgeting have missing boundary conditions

`docs/sound-voices.md:49–61`, `docs/sound-samples.md:59–68`.

- Frequencies are limited to 20–20,000 Hz.
- Durations and decay values must be positive and at most 10 seconds.
- A sample variant must be a nonnegative integer.
- Noise voices share one sound-budget identity.
- The budget window uses a strict frame difference of less than 15. It represents a quarter second only at 60 fps.

**Evidence:** `src/core/sound/voice.ts:77,115–128,180–215,243–261,320`.

---

## Remaining contradictions

### 41. The README and usage guide give opposite instructions about using the package CLI

`README.md:235–239` versus `USING.md:390–401`.

The README says adding Dapple as a dependency does not give a working command line. The usage guide documents exactly that workflow.

**Evidence:** `package.json:6–8` declares the executable. `bin/dapple.js:12–27` loads the TypeScript implementation through tsx.

The usage guide reflects an implemented launcher, including the local-link workflow. I did not independently verify a packed installation or npm publication.

### 42. Picture callbacks are described as running only for new versions

`docs/start.md:119–123`, `src/core/tea.ts:395–398`, `src/core/paint.ts:365–368` versus `docs/draw-pictures.md:61–67`.

Headless auditing deliberately reruns callbacks for reused versions. This also applies to `pixels` fills. The newly computed drawing or bytes are compared with the cached version, which remains the one returned.

**Evidence:** `src/scene/recorder/picture-calls.ts:90–98,111–124`.

The detailed picture guide describes the picture audit correctly. The shorter descriptions and editor tooltips can cause agents to misinterpret logs, runtime measurements and callback counts.

---

## Statements agents are likely to misread

### 43. The introductory `Msg` definition looks like a complete type

`docs/start.md:64–74`.

It omits pointer modifiers, pointer type, button, click count and `cancelled` on release. The HTML branch makes `msg` optional across every event, although it is required on links and absent on presses and closes.

**Evidence:** `src/core/tea.ts:137–174,201–204`.

The most consequential omission is cancellation. Treating every pointer release as a click can activate an object when a second finger starts a pinch.

### 44. Headless frame ordering reads like a universal runtime guarantee

`docs/contract.md:51–63`.

The guide describes scripted inputs, then one tick, then one draw. A browser performs an initial draw after `init`, can advance multiple ticks before drawing, and can skip a draw when nothing is dirty. A snapshot in an event file also does not reach `update`.

**Evidence:** `src/browser/runtime/engine.ts:104–107,274–285`, `src/headless/tea-runtime/runner.ts:166–178`, `USING.md:186–188`.

The final sentence qualifies the drawing claim as headless. The introductory wording and numbered steps leave considerable room for a broader interpretation.

### 45. Two apparently usable Markdown examples fail strict TypeScript

I checked the examples in memory against the installed declarations, providing surrounding imports and model declarations where the excerpts intentionally omit them.

| Example | Result |
|---|---|
| `docs/embed-html.md:11–17` | TS7006 for `cl` and TS7031 for destructured `mount` and `figure` |
| `USING.md:361–374` | TS7006 for the `values` argument of `useCallback` |
| `docs/start.md:34–36` | TS2391 when pasted into a `.ts` file. These are illustrative signatures without implementations |

**Evidence:** The strict settings are consistent with `tsconfig.json:6–10` and the checking approach in `src/headless/sketch-types.ts:185–207`.

The default-export example is particularly misleading because saying the CLI ignores `default` can suggest that TypeScript ignores errors inside it too.

The other sampled blocks from README, brushes, images, pictures, text, styles, regions, sound, pixel art, lighting, shapes and React mounting passed with their required context. Separate calls exercising `polyline`, `clipRule` and boxed `v.image` also passed.

### 46. The brush and paint descriptions leave three avoidable ambiguities

`docs/draw-shapes.md:74–86`, `docs/draw-styles.md:58–60`, `docs/brush-strokes.md:163–167`.

- The list of stroked shapes omits `roundRect`.
- Saying every shape is one mark is difficult to reconcile with separate tapering of path subpaths.
- The statement that `none` reads as zero concerns CSS color components. A standalone `"none"` used as paint disables painting.
- The dotting threshold's “at least 30 of them” means 30 total brushed marks. Nine short marks among 30 can satisfy the proportion test.

**Evidence:** `src/scene/recorder/view.ts:169–174`, `src/scene/recorder/style.ts:45–57`, `src/headless/scene/dotting.ts:20–26,146–148`.

---

## Warning audit

This expands findings 21 and 24. I distinguished warnings that tell an author what to change, warnings that merely explain what happened, and operational notices that have no meaningful sketch-side repair.

### Warning text that already gives useful remedies

| Warning family | Evidence |
|---|---|
| Unreturned drawings | `src/scene/recorder/notes/record.ts:99–106` |
| Unused `hitPad`, misplaced lights, lit group without a light | `src/scene/recorder/resolve.ts:167–172,215–218,231–234`, `src/scene/recorder/light.ts:122–131` |
| Missing font family, ordinary text overlap | `src/scene/recorder/text.ts:52`, `src/scene/recorder/text-checks.ts:115` |
| Stationary off-canvas drawings, text crossing an edge | `src/scene/recorder/off-canvas.ts:71,201` |
| New picture version every frame, unsafe region grouping, escaped region bounds | `src/scene/recorder/picture-calls.ts:44,75`, `src/scene/recorder/audit.ts:73` |
| GPU work counters, effect limits, turned pictures and accumulating picture keys | `src/gpu/budget.ts:68–99,143–148,196–206` |
| Unnecessary redraws and repeatedly static drawing | `src/scene/same-drawing/watch.ts:290–337` |
| Changing shader source and exceeded shader loop limits | `src/gpu/shader-user.ts:166`, `src/headless/scene/surface.ts:314` |
| Dropped sound voices | `src/core/sound/voice.ts:275–276` |
| Undeclared ordinary keys | `src/headless/keys-decl.ts:81–82` |
| Malformed `#msg:` text | `src/scene/html/markdown.ts:74` |
| Animation frames too short, poor part-map overlap | `src/headless/animation/animate.ts:165`, `src/headless/partmap/cut-pieces.ts:293` |

### Warning text that falls short of the documented promise

| Warning | What the author gets | Evidence |
|---|---|---|
| Faint marks | An actionable opacity suggestion and a nonexistent `gesture(...)` call | `src/headless/scene/faint.ts:82` |
| Dotting | Measurements and two documentation references, without an explicit adjustment | `src/headless/scene/dotting.ts:148` |
| Missing glyph | Character, font and visual consequence | `src/scene/recorder/text-checks.ts:121` |
| Additional overlaps or faint marks | Suppression notice | `src/scene/recorder/text-checks.ts:114`, `src/headless/scene/faint.ts:79` |
| Moving off-canvas drawings | Possible camera or sign problem | `src/scene/recorder/off-canvas.ts:77` |
| Stale pictures, shared keys and stale pixels | Likely cause and sometimes the first difference. The remedy is implicit | `src/scene/recorder/picture-calls.ts:49–55,121` |
| Transparent pixels | Alpha location and opaque value. The remedy is implicit | `src/scene/recorder/picture-calls.ts:124` |
| Unsupported Markdown images, HTML or links | Fallback behavior or invalid content | `src/scene/html/markdown.ts:99,103,113,119,150` |
| Activity failures | Omission and explanation. An array can produce the confusing message “returned object, not an object” | `src/core/activity.ts:38–40,52` |
| Page-reserved keys | Explanation of why they cannot reach the sketch | `src/headless/keys-decl.ts:78` |
| Unsupported SVG drawing and browser shader compilation | Description of skipped or failed drawing | `src/svg/lower.ts:79–83`, `src/gpu/shader-user.ts:135` |
| Invalid host parameters and triggers | Ignored or clamped value and reason | `src/browser/param-validate.ts:65–73,93–101`, `src/browser/mount.ts:422,432` |
| GPU loss and animated WebP fallback | Operational notice or automatic recovery | `src/browser/scene/shared-gpu.ts:71`, `src/headless/animation/webp.ts:208` |

The messages supplied to `u.warn` and `v.warn` are author-controlled, so the framework cannot guarantee that those contain a remedy either.

### 47. Warning absence is too easily interpreted as proof of correctness

**Missing behavior.** `docs/draw-basics.md:51`, `docs/draw-styles.md:52–54`, `docs/perf.md:78–85`.

There are several important suppression and aggregation rules.

- Unreturned drawing diagnostics are capped at eight new warnings per frame.
- Faint marks are deduplicated by source line and limited to eight detailed warnings per run.
- Off-canvas detection aggregates by source line. Another drawing from that line appearing on the canvas can prevent the diagnostic.
- The unused-padding check skips picture bodies because a placement might name them.
- The repeated-drawing checks deliberately exclude some situations, including sound activity.

**Evidence:** `src/scene/recorder/notes/record.ts:11,99–106`, `src/headless/scene/faint.ts:18,70–82`, `src/scene/recorder/off-canvas.ts:188–195`, `src/scene/recorder/resolve.ts:167–171`, `src/scene/same-drawing/watch.ts:275–278`.

For an agent using warnings as a verification tool, these limits matter as much as the warning thresholds.

---

## Internals leaking into author documentation

These are lower priority. They are judgments about what an author needs to know, distinct from factual errors.

### 48. README contains editorial instructions in its source

`README.md:1–11,78–84,130–135`.

An agent reading the repository sees the README drafting brief, prior editorial decisions, reader assumptions and review prompts. These are invisible to a person reading rendered Markdown.

The site's build consumes README content at `site/build.ts:104–109`. The editorial instructions do not describe sketch behavior or a requirement the author must satisfy.

### 49. The animation guide asks readers to modify generated documentation

`docs/animation-principles.md:119–123`.

The open question about “cute or awesome” ends by instructing a session to record its findings there. That is an experimental research instruction embedded in author guidance.

`AGENTS.md:64–65` explicitly says to edit facts and leave generated documentation alone. The generated file's own header also identifies the source of truth.

### 50. Author-facing declarations describe declaration-build and checker plumbing

`src/exports/images.d.ts:1–7`, `src/core/tea.ts:486–491`.

The image import comment explains Bee Box's declaration build and checker roots. The `TeaModule` comment walks through the internal generic inference and checker source.

The parts an author needs are the accepted file extensions, imported byte type, required exports and strict compatibility of their signatures. The build-system details offer little assistance in writing a sketch.

---

## Counts

These are counts of distinct findings, grouping closely related instances of the same documentation problem. The warning tables expand existing findings.

| Category | Count |
|---|---:|
| 1. False statements | 16 |
| 2. Stale names, options, defaults, units and references | 5 |
| 3. Missing API or behavior | 16 |
| 4. Contradictions between documents | 6 |
| 5. Predictable misreadings and example problems | 4 |
| 6. Unnecessary implementation or editorial detail | 3 |
| **Total** | **50** |

## The ten fixes I would make first

1. **Correct the failed-run and output-directory guarantees.** An agent must be able to distinguish current evidence from stale artifacts. Finding 1.
2. **Qualify the completeness of `--scene`.** Include the winding-rule and short-coordinate counterexamples. Finding 2.
3. **Document the default page destination and its deletion by `run`.** Finding 3.
4. **Resolve the React `activity` discrepancy.** The documented host event contract currently exceeds what the wrapper delivers. Finding 4.
5. **Explain hits through masks, transparent pixels and zero-opacity groups.** Finding 5.
6. **Correct the `v.clip` options statement in the source fact.** Finding 6.
7. **Correct the editor's picture-placement description and callback guarantees.** Findings 7 and 42.
8. **Make the conditional light-position requirement explicit.** Finding 8.
9. **Reconcile the exclusive import rules with images and generated part-map data.** Finding 9.
10. **Repair the stale controls fact before regenerating documentation.** Finding 10.

