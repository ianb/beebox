*A dated record: a design proposed on 14 December 2026, written by Astra 6.3 (gpt-6.3-astra) at Claude's request after the owner's remarks quoted in it. It was a proposal for the owner's review when written; see the changelog and the docs for what was built.*

# A figure declares its inputs

**Design for review · Astra · 14 December 2026**

## Summary

The owner, 14 December 2026:

> “I would like it not to receive input that it doesn't want to use, because we want to know that it's not contingent on those inputs… that's true for like all the kinds of inputs, I think.”

**My proposal is one declaration of what can affect a figure, and one optional function that says when it next wants time.** The declaration is part of the figure's public contract. A host can read it from the manifest before loading the figure.

A figure with no declaration is a still illustration. It needs `draw` and, if it has a model, `init`. It needs no `update`, clock, input listeners, animation loop or playback controls.

A figure can take settings, clicks, dragging, keys or HTML actions without taking time. It draws at the start and after inputs. A map can be quite interactive and have no clock.

Time has three declarations.

| `inputs.time` | What the figure receives | What the host does |
|---|---|---|
| `none` or omitted | No ticks | Draw on change |
| `request` | Ticks requested by `wake(model, params)` | Run, set an alarm or sleep |
| `always` | Every tick | Run while visible and playing |

For `request`, `wake` returns `never`, `next`, or `{ at: tick }`. A button can dip for eight ticks and then go to sleep. A lamp can wake an hour later. An animation can start at mount and finish without any interaction. A figure can change its mind whenever its model changes.

I would keep the existing simulated clock. Tick 120 still means two seconds at the default rate, even if the figure received only ticks 0, 1 and 120. Alarms are absolute simulated tick numbers. Replay jumps over the intervening silence.

**Sleeping and being at rest are different.** A figure waiting for an alarm is asleep but has future work. A figure at rest has no future model changes scheduled. Neither condition can be inferred from an unchanged drawing.

I would make three changes to Claude's sketch.

1. **Include dependencies other than messages.** Settings, the run's seed and `u.today` count. There are otherwise ways for an apparently input-free figure to vary.
2. **Separate receiving a setting from receiving a message about its edit.** A color picker can change what `draw` sees without requiring `update`.
3. **Make running until rest a bounded operation.** Some excellent examples of on-request time never reach rest. A repeating alarm is one.

My proposed classification of the existing work is:

| Collection | No time | On request | Always | Total |
|---|---:|---:|---:|---:|
| Examples | 8 | 7 | 5 | 20 |
| Tracked gallery entries | 4 | 8 | 8 | 20 |
| **Total** | **12** | **15** | **13** | **40** |

These are migration recommendations from reading the programs. Three of the 40 would have no inputs whatsoever. Eight more can lose their continuous clock while retaining animation indefinitely or in some states. The inventory below distinguishes the untracked Oz map and the reading page's supporting figures.

A figure's inputs also tell a host when a static representation suffices. **A still illustration whose drawing is supported by SVG should default to SVG.** Renderer support, author preference and what has actually been checked belong in the manifest alongside the inputs. They are separate facts.

I would build the declaration and enforce it before changing the clock.

---

## 1. What a figure takes

The owner, 14 December 2026:

> “if there's no inputs, then this is a static picture, which is a totally valid use case, like 100%.”

### The declaration

I propose the entry-module export `inputs`, a constant satisfying `InputsDecl`. It is optional. Its absence means exactly the same thing as an empty declaration.

Here and below the notation describes the proposed data contract, without implementation code.

| Field of `inputs` | Accepted declaration | Omitted means |
|---|---|---|
| `time` | `"none"`, `"request"` or `"always"` | No time |
| `pointer` | A list drawn from `"down"`, `"hold"`, `"drag"`, `"hover"`, `"click"` | No pointer |
| `keys` | A list of exact key values, or `"all"` | No keys |
| `wheel` | `true` | No wheel |
| `pinch` | `true` | No pinch |
| `html` | A list drawn from `"press"`, `"link"`, `"close"` | No HTML actions |
| `params` | The existing record of named settings and buttons, with the addition below | No settings or buttons |
| `seed` | `true` | No run-dependent randomness |
| `today` | `true` | No access to the mounting date |
| `motion` | `true` | No access to the reduced-motion preference |
| `hint` | Short text | Host supplies its ordinary cue |
| `hintCorner` | One of the existing four corner names | Existing default |

Unknown fields, misspellings, empty lists and contradictory combinations are errors. The declaration is immutable, JSON-compatible data. A local constant can hold a long `params` record and be referenced from `inputs`. Only `inputs` is exported as the declaration.

For three actual figures, expressed as manifest data:

| Figure | Declaration |
|---|---|
| Paint mixing | `{}` |
| Lamps | `{"time":"request","pointer":["down"]}` |
| Pan and zoom | `{"pointer":["drag"],"wheel":true,"pinch":true,"hint":"Drag or scroll to move, pinch to zoom"}` |

There is useful precedent for parts of this. HTML distinguishes a [button input](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/button) from editable values. SVG's [`pointer-events`](https://www.w3.org/TR/SVG2/interact.html) determines what can be hit. [Elm subscriptions](https://guide.elm-lang.org/effects/time) put an ongoing request in a function of the model.

I would borrow those distinctions. `inputs` itself is a Dapple name. It answers the same question for every kind of dependency.

### Pointer input

The current `PointerMsg` already has most of the needed vocabulary. I would keep its phases and declare which interactions produce them.

| Declaration | Messages delivered |
|---|---|
| `down` | A press, immediately |
| `hold` | A press and its release, including cancellation |
| `drag` | A press, moves during that press, and release or cancellation |
| `hover` | Moves over the figure and leave |
| `click` | One completed activation, with a new `click` phase |

`drag` includes `hold`, which includes `down`. Redundant declarations are unnecessary. `hover` combines with any of them, and a move is delivered at most once.

A `click` requires a press and release on the same target, within a documented movement tolerance, without cancellation. The host recognizes it and delivers only the result. A drag that implements its own selection rules, such as Town map, continues to take `drag`. I would disallow combining `click` with a raw press declaration in the first version.

Most existing figures that describe a click actually act on **down**. Preserve that behavior during migration. Switching them to completed clicks is a separate design decision.

A pointer declaration includes its coordinates, hit names, pointer type, button where applicable, and modifier state. These are attributes of that input. A figure needn't declare keyboard input to distinguish Shift-drag.

One current attribute is problematic. `src/core/clicks.ts` computes `clicks` from the elapsed simulation ticks, using a 30-tick interval and six-pixel tolerance. This is a hidden time dependency.

I propose removing that count from ordinary pointer messages. A later opt-in for multiple clicks could supply a recognized count as part of a recorded activation. No existing example or gallery entry I inspected needs the runtime's count. Neon Herbarium keeps its own count of repaints.

A pointer click on a drawing also carries no automatic promise of keyboard activation. A semantic HTML button has that advantage. The [browser's click event](https://developer.mozilla.org/en-US/docs/Web/API/Element/click_event) is a useful precedent for activation across devices.

### Keys and gestures

Keep the present exact key spelling, case sensitivity, down and up phases, repeat suppression, engagement rules and hint. Keep `"all"` as an explicit exceptional choice. Escape, Tab and browser shortcuts stay with the host.

A declared key supplies both phases so a figure can track a held action, and the runtime can release held keys on disengagement. A future refinement could allow down-only keys if the extra distinction earns its cost.

Wheel and pinch get separate fields because their browser behavior differs. The wheel requires engagement. Pinch already works independently. Neither implies pointer movement.

### Settings are inputs

A setting affects the drawing even when its edit needs no model update.

The declarations currently live in `src/core/tea.ts`, with value resolution and validation spread across `src/browser/param-validate.ts`, `src/headless/tea-load.ts` and the inputs parser. I did not find a separate `src/core/params` implementation on main.

I would retain the number, boolean, select, text and button kinds, including labels, hints, bounds, panel visibility and control placement. Add one field to value-bearing settings, **`notify: true`**, default false.

| Kind | What happens when it changes |
|---|---|
| Ordinary setting | Replace the resolved value, redraw, report the change to the host |
| Setting with `notify: true` | Do the above and deliver a `param` message to `update` |
| Button | Deliver a `button` message with its name. There is no stored value |

The setting is already changed when `update` runs. `u.params` and the `p` argument to `draw` keep their current meaning. `init` reads initial values, with no synthetic edit messages.

For example, Brushes needs five settings and no messages. Answer box needs the text setting `answer` with notification because it updates its verdict. Orbit needs a reset button and three ordinary settings.

`d.control` places a declared control. It creates no additional input. A button drawn with `d.buttons` is different in one respect. Its key belongs to the HTML layer and sends an HTML press, rather than invoking a named setting-panel button. The distinction matters for dynamically generated controls.

I would keep the existing HTML action vocabulary. The declaration says which kinds of action can arrive. The currently drawn HTML says which item keys are available. A passive popup needs no HTML input declaration.

### Other dependencies

| Dependency | Proposed rule |
|---|---|
| `seed` | Enables `u.random`, `u.randomChoice` and run-seeded `d.noise`. Pure helpers given a seed by the figure remain available. |
| `today` | Enables `u.today`, fixed at mount and preserved across restarts. |
| `motion` | Enables a fixed `u.reducedMotion` boolean supplied at mount. |
| Size, fonts, images | Part of the figure and its rendering environment. Record them for reproducibility. They do not independently send messages. |
| A changing viewport | A setting, as in the Powderhorn map. No implicit viewport input. |
| Sound, cursor, logging, warnings, snapshots, `summary` | Outputs. They grant no input capability. |

This distinction leaves ordinary static illustrations easy to write. A figure can use the same explicit, fixed seed in a pure noise helper on every rendering. If the author wants changing seeds from outside, declare `seed`.

Text measurement is an existing limitation on stronger claims of purity. A program using `u.textWidth` can make a decision that depends on font metrics. The declaration describes dependencies under a specified rendering environment. It cannot guarantee identical layout across different fonts and text engines.

## 2. The manifest

I would use `dapple.json`, following the vocabulary work. A host should be able to read it without importing TypeScript, constructing a model or opening a GPU device.

| Manifest field | Owner of the information |
|---|---|
| `title`, `description`, credits | Author |
| `inputs` | Generated from the entry module |
| `size`, declared images, presence of `sound` and `summary` | Generated |
| `moments`, `preview` | Author |
| `presentation` | Author's host-overridable defaults |
| `renderers.targets`, `renderers.preferred` | Author |
| `renderers.checked`, observed unsupported features | Verification tools |
| `hosts` | Individual hosts, preserved by Dapple |

Generate the mirror when preparing a figure for distribution. Check it against the module during validation and in CI. Preserve the authored sections. A stale generated section fails the check with a readable difference.

I would begin with generation from the validated module at build time. Requiring the host to execute the figure is unnecessary. Requiring a new static evaluator for TypeScript constants is also unnecessary for the first version. Build tools already load the entry module.

Normalize omitted fields in the generated description sufficiently that every host agrees about defaults. Include a contract version and a digest covering the entry module, its dependencies and the generated facts. A renderer check belongs to that revision.

The declaration describes what the figure **may ever** use. The manifest does not predict whether a particular mount currently wants time.

## 3. Enforcement

The current `Msg` union in `src/core/tea.ts` is shared by every figure. This is why several examples have long lists of cases whose entire purpose is to return the model unchanged.

### Types

I propose `Msg<typeof inputs>`. The generic argument is the literal declaration, preserved with `as const satisfies InputsDecl`. For the entry module, a bare, unrestricted `Msg` should cease to be the normal spelling.

The resulting union contains:

- `tick` only for `request` and `always`.
- Only the pointer phases the declaration permits.
- Only the declared key literals, or the allowed general key type for `"all"`.
- Each declared gesture and HTML action.
- A discriminated union of notified setting names and their corresponding value types.
- A union of actual button names.

For a figure with no messages, the message type is `never`. `update` may be omitted. I would also allow `init` to be omitted for a model-free drawing, using a fixed empty model.

`UpdateTools` and `DrawTools` need the same information. In particular, a missing `today` must remove `u.today` from the type. A missing `seed` must remove access to run-dependent randomness in both tools.

The existing virtual boundary in `src/headless/sketch-types.ts` infers the model and setting declarations. Extend it to infer `inputs` and verify the matching contract, including the presence or absence of `wake`.

There is a TypeScript subtlety here. A function accepting a broader message union can safely be called with a narrower one. Ordinary function assignability therefore won't catch every author who has annotated `update` with the old broad `Msg`. Require the entry's declared message parameter to agree with the inferred union in both directions. Also diagnose widened declarations that have lost the key or setting literals.

### Helpers

Keep reusable message types for individual families, such as `PointerMsg` and `HtmlMsg`. A helper doing generic pointer handling can accept a broader pointer union than a particular caller receives.

A helper that needs only refresh ticks can take the tick member. A helper that needs exactly a figure's messages can import its exported type alias through the existing permitted module structure, or receive a generic message type.

A helper never gets to subscribe on behalf of the figure. Its caller supplies messages and capabilities. The entry module remains the only place an external host must inspect.

### Runtime

Use one validated, normalized declaration and one acceptance rule across the browser, CLI and programmatic runner.

1. Validate the declaration once at the module boundary.
2. Install browser listeners only for needed interactions.
3. Validate again at dispatch, including host methods, recorded input and synthetic cancellation.
4. Construct only the capability objects the declaration permits.
5. Validate a requested wake and the outputs of `draw` that create actionable controls.

The distinctions at dispatch should be straightforward.

| Situation | Result |
|---|---|
| An undeclared DOM interaction | Leave it to the page |
| An undeclared input in an inputs file | Error naming the line and declaration |
| An invalid host `setParam` or `press` | Existing warning and rejection behavior |
| Undeclared access through an untyped module | Clear runtime usage error |
| A declared message ignored in the current state | Existing engagement verdict |

Today replay delivers undeclared keys with a warning while it rejects undeclared gestures. I would end that discrepancy. `--no-typecheck` must still enforce the contract.

For settings, preserve the deliberate distinction between a live slider's clamping and scripts testing finite numbers outside its range. Make the validation policy explicit and shared by the two runtime implementations.

Keep the headless determinism guards and the lint restrictions on ambient clocks, randomness, mutable state and imports. Add lint for unused declared families, broad entry-message annotations, and actionable HTML drawn without the corresponding declaration. Unused-input lint should begin as a warning. Static analysis cannot reliably follow every helper.

This is a contract for Dapple programs. It doesn't establish containment of arbitrary JavaScript.

## 4. Time

The owner, 14 December 2026:

> “There is also possibly alarm. Saying you want to come back, but not at the next animation frame or whatever.”

### One request for the next tick

I recommend the optional export **`wake(model, params)`**, required exactly when `inputs.time` is `request`.

| Result | Meaning |
|---|---|
| `"never"` | No autonomous model change is scheduled |
| `"next"` | Deliver the next available tick |
| `{ at: 120 }` | Deliver tick 120 |

Call it after initialization and after each change to the model or settings, including a tick. It is synchronous, pure and guarded like `draw` and `sound`. Its result replaces the previous request.

I prefer the function over `u.requestTick()` or a second return value from `update`. It covers initialization, cancellation and settings that change without a message. It also lets the runner ask the question again without repeating an update. An imperative request would need rules about accumulation, persistence and cancellation. A second return value would change every update signature.

Elm's `subscriptions(model)` is the right precedent. I would use `wake` because the other inputs have already been declared and need no dynamic subscription machinery.

One absolute alarm is sufficient. A figure with several deadlines keeps them in its model and requests the earliest. A repeating alarm advances its deadline when it receives the tick. There is no implicit interval, callback handle or alarm message.

A requested `at` must be a safe nonnegative integer strictly later than the last completed simulated tick. A figure that wants an alarm relative to an interaction requests `next` to establish the start time, just as Lamps already stamps a pending light on its next tick.

### The clock

Keep the vocabulary branch's `tick` number, `t` in seconds and `--tick-rate`. The browser uses 60 ticks per simulated second. The default headless rate is also 60.

A tick number is a **position on the simulated timeline**. Receiving tick 120 does not imply receiving the preceding 120 messages.

| Simulated tick | Input or request | What `update` receives |
|---:|---|---|
| 0 | Start with no pending work | Nothing |
| 10 | Button pressed, requests `next` | Button, then tick 10 |
| 11–17 | Dip continues | Seven ticks |
| 18 | Dip finishes, alarm set for 120 | Tick 18 |
| 19–119 | No work requested | Nothing |
| 120 | Alarm due | Tick 120, `t = 2` |
| 121 onward | `never` | Nothing |

For a timed figure, simulated time advances while the mount is visible and playing, including quiet intervals. A resting mount needs no repeating timer to keep that fact. It can calculate the elapsed position when awakened. A figure with `time: none` has no such timeline.

The ordering at a timed position is:

1. Deliver the external inputs in recorded order.
2. Reevaluate the request, including any cancellation or newly started animation.
3. Deliver at most one tick if due.
4. Collect sound, determine the next wake and draw as needed.

`next` requested by an external input means the current position's tick if it has yet to run. `next` requested by that tick means its successor. Initialization precedes tick 0.

A wake at an absolute deadline can be cancelled by an earlier input, including one ordered before the tick at that deadline. A figure that returns a stale deadline after processing it gets a diagnostic.

The browser records positions for timed inputs. Replay uses those positions and the same rate. The runner advances directly to the earliest pending input, alarm, required observation or end boundary. No random numbers, messages or intermediate integration steps are invented on a jump.

### At rest

I would expose three related facts.

| Fact | Meaning |
|---|---|
| `nextWake` | The figure's current request, normalized across all three time modes |
| `atRest` | No pending external inputs and `nextWake` is `never` |
| `suspended` | The host has stopped simulated time |

An always-running figure is never at rest. A figure may be visually unchanged, at rest, and still accept a drag. A held ball can be at rest until the next pointer move or release. A figure waiting for an alarm is not at rest.

`atRest` concerns the model. A sound already playing or a surface waiting for repaint can require host work after the model has settled.

### Motion and effects

The existing motion library largely fits.

| Existing mechanism | Treatment |
|---|---|
| `d.tween`, `d.tweenPoint`, `d.ease` | Remain pure functions of supplied arguments. The model supplies progress. |
| Closed-form spring and `springSettle` | Evaluate at the received time. Use the known settling duration to stop or wake. |
| `springStep`, numerical physics | Request consecutive ticks while integrating. Snap to an explicit resting state. |
| `emit` and other time-indexed particles | Sample at `t`. Stop after the last possible particle dies, or request the next burst. |
| Stateful particles | Request consecutive ticks while particles need simulation. |
| A permanently looping animation with held drawings | Request the next drawing boundary if cheaper than ticking continuously. |

A jump in `t` is real. An Euler integrator must never silently interpret a long gap as one normal step or one enormous step. A sleeping simulation is either genuinely settled, or it has an explicit way to advance analytically.

There is a useful migration trap in Fractal paint. It stamps a new stroke using the last tick stored in the model. After a long sleep that number can be stale. Stamp it on the first requested tick after finishing the stroke.

### Sound

`src/browser/runtime/voices.ts` currently advances its waiting voices when the engine collects sound after a tick. `src/headless/tea-runtime/runner.ts` also collects after ticks. Both need adjustment.

A sound is an output with a schedule. A figure can make a sound on a button press without subscribing to time.

I propose collecting `sound` after initialization and after a completed input/tick batch. Preserve voice IDs, deduplication, budgets and the prohibition on backdating a newly introduced voice.

Allow a voice starting immediately to say `at: "now"`. Normalize it to the batch's audio position in the runtime. Absolute numeric `at` remains available to timed figures. A clockless figure may emit an immediate sound. Future numerical scheduling requires time.

The host maintains a separate queue of due voices. The earliest queued start can wake audio without delivering a model tick. Browser playback keeps its user-gesture requirement. Pause, restart and off-screen suspension retain their sound rules.

Headless runs should distinguish the end of simulated input from the end of the audio. An until-rest run can include the resulting sound's tail in its WAV and waveform. A fixed-duration run retains a fixed cutoff. An untimed sequence needs an explicit playback spacing to produce a combined audio timeline.

`u.today` stays fixed at mount, with the current recorded-date and `--date` conflict check. It grants no midnight alarm and no general clock.

### The little animation

The owner, 14 December 2026:

> “It might be the button clicking down or something. But now, in order to be able to do that, you have to declare always wanting time.”

For a native HTML button I would use the browser's ordinary pressed appearance. It needs no figure time.

For a button drawn by the figure, a depressed appearance during a press needs only `hold`. A dip that continues after release needs `request`. The figure records the action immediately, requests a short sequence of ticks and returns to rest.

I would **defer a general presentational-transition mechanism**. It introduces another clock, another notion of rest and difficult questions about snapshot timing, hit geometry, interruption and the meaning of a recorded image. On-request time solves the immediate problem.

If many figures later need animation that must be invisible to the model, a narrowly scoped transition on a named drawing would be worth revisiting.

## 5. The inputs file and the runner

The inputs file names external inputs and observations. A tick is supplied by the runtime. It is never a line the author must write.

### Two forms

| Form | Meaning |
|---|---|
| Sequence | Entries have no `tick`. Process in file order. |
| Timeline | Entries have nonnegative integer `tick` positions. Preserve file order within a position. |

The file is one form throughout, apart from run metadata such as `today`. Reject mixtures with an explanation. A timed figure can use either form. A clockless figure uses a sequence.

A sequence for Answer box could be read as follows.

| Order | Input |
|---:|---|
| 1 | Set `answer` to `16` |
| 2 | Press `tile-H` |
| 3 | Press `tile-O` |
| 4 | Snapshot labeled `both masses shown` |
| 5 | Set `answer` to `18.016` |
| 6 | Snapshot labeled `right` |

There is no invented delay between those actions.

In a sequence, finish the input and draw its result before proceeding. For on-request time, automatically run to rest between ordinary actions. Add an explicit observation directive **`advance`** with a `ticks` count for examining a transition partway through, and a directive **`rest`** for asking to finish it. An immediately following `advance` suppresses the automatic settling for that action. A snapshot observes the current result.

For closely overlapping actions, rapid repeated presses, real-time dragging or an animation that never settles, use the timeline. It is the unambiguous recording format for a timed browser session.

A sequence for an always-running figure requires explicit advances or a fixed horizon. It cannot automatically settle.

I would provide the following run defaults.

| Figure and script | Default end |
|---|---|
| No time | After the last input, or the initial drawing |
| Request, sequence or no file | At rest |
| Request, timeline | After the last scheduled entry and subsequent rest |
| Always | Existing 120-tick default, extended to include the last requested observation |

`--ticks N` requests the exact interval `[0, N)` for a timed run. It wins over automatic settling. An input outside the interval is an error. `--ticks 41` includes tick 40. A sleeping figure can be observed at tick 40 without receiving it.

Reject `--ticks` for a clockless figure after migration. A compatibility reader can accept old numbered files and discard their positions with a diagnostic when ordering suffices.

**Until rest must have a deterministic budget.** I suggest a default of 36,000 delivered ticks or 10,000 alarms, whichever comes first, with an explicit override. Jumping to an alarm a day away costs one delivery. Exhaustion fails with the last request, the elapsed simulated time and a suggestion to specify `--ticks`.

Fence weaving's recurring gusts and Pendulum lab's free swing are real reasons to require this.

### Hits and order

Today both runtimes resolve a pointer hit against the preceding completed state. The browser's `HitScenes` can reconstruct that scene when several ticks elapse before a screen redraw. Headless `ScriptedPointer` aims at named drawings using the previous scene. Tick 0 currently has no preceding hit scene, even though the browser shows an initial drawing.

I would establish the initial drawing as a valid hit scene in both runtimes. The first input can then target a visible named drawing. This is an intentional compatibility change.

For a timeline, inputs at the same tick all see the preceding committed scene. For a sequence, each action commits a new scene. Repaint after a font load or a density change doesn't create an extra input position.

Retain named targeting, coordinate fallback, nested hit names and lazy wheel/pinch hits. Continue using Dapple's hit semantics across renderers.

`mousepath` in a timeline retains its existing interpolation over ticks. In a sequence it visits the supplied points in order, with no time interpolation. A drag requires a preceding down. Capture loss and pinch takeover still produce a cancelled release.

The HTML layer is a useful caution. Currently a scripted HTML action whose button or link cannot be found is folded with an informational note, because paused browser recordings can contain several actions at one position. With committed sequence actions, validate against the preceding HTML state. For timeline recordings preserve the existing diagnostic where an intermediate state cannot be reconstructed. An undeclared HTML action kind always fails.

### Snapshots and capture

I would keep the vocabulary branch's `tick-0040.png` for timed runs. For untimed runs use **`input-0000.png`** for the initial image, then `input-0001.png` for the result of the first input, and so on. A snapshot directive labels an image without incrementing the input count.

| Capture reason | Untimed | Timed |
|---|---|---|
| Initial and final image | Yes | Yes |
| Delivered external input | Yes | Yes |
| Reaching rest after motion | — | Yes |
| Explicit snapshot or `d.snapshot` | Yes | Yes |
| Ordinary log | Yes | Yes |
| Periodic capture | No | Existing `--every N` |
| Warning alone | No | No |

Keep the current quiet interior moves of a path, duplicate-pixel elimination, explicit labels and snapshot-only policy. A timed `--every 1` records the duration of a held image without calling `update` or `draw` for every skipped position. Identical images can reference the previous PNG.

The current recorder knows the final tick in advance. Until-rest runs need a finalization operation that can capture the last state when the run ends.

I propose writing a small machine-readable index alongside `transcript.md`. It records the run kind, tick rate if any, duration, ordered observations, labels, image references, held intervals and whether the run completed. Currently `animate` reads the transcript header and reconstructs the timeline from filenames. That becomes fragile once there are untimed runs, rests and alarms.

- **`cli sheet`** reads the index. A sequence's default cells are its successive results. Add `--inputs` for an explicit list of input numbers, analogous to `--ticks`. Preserve the existing indication when a requested position shows an earlier capture.
- **`cli animate`** uses actual timed durations, including skipped intervals. It requires sufficient captures to represent the animation accurately. For a sequence, require explicit `--fps` to turn successive inputs into a slideshow. Without it, explain that the sequence has no duration. A one-image run needs no animation.

### Moments

The owner, 14 December 2026:

> “room for … specific moments (as inputs)”

Each named manifest moment should be a reproducible recipe.

| Field | Meaning |
|---|---|
| `title` | Human description |
| `inputs` | Relative path to an inputs file, or an inline sequence/timeline |
| `seed`, `today`, `params`, `reducedMotion` | Optional declared initial dependencies |
| `at` | An input number, a tick number, a snapshot label or `"rest"` |

`preview` names a moment. An omitted `at` means the end of the recipe under the ordinary runner rules. A moment for an untimed illustration can consist solely of settings.

For example, the current Lamps inputs file could provide three moments using its labels for the first dip, the overlapping warm-up and all lamps lit. A single recipe can support all three.

A moment isn't a serialized model. Running it exercises the same inputs, hit testing, randomness and clock as an ordinary run.

## 6. Browser and mounts

`src/browser/runtime/engine.ts` currently draws the starting model and schedules a continuous animation-frame loop. It can avoid a redraw when the model reference and settings are unchanged. It still advances the clock, delivers ticks and calls the frame callback. Even a paused mount polls for inputs.

That architecture is close to what is needed. Most of the drawing optimization can stay. The scheduling policy changes.

### When the browser runs

| Work pending | Browser action |
|---|---|
| None | No animation-frame callback or timer |
| External input or invalidated surface | Schedule one flush and repaint |
| `next` | Use the current fixed-step animation loop |
| Future alarm | Set one timer, accounting for the simulated clock |
| Due audio only | Service the audio queue without a model tick |
| Paused | Process external inputs, hold simulated time |
| Off screen or hidden | Suspend the clock and autonomous work |

Retain the current frame clock's drift correction and catch-up limit during continuous motion. An intentional sleep needs its own elapsed-time calculation. The present frame clock interprets a gap over 250 ms as one step, which would defeat an alarm.

An arriving input cancels a pending timer if necessary. Recompute after processing. A late timer executes the scheduled simulated tick at its declared position. Evaluate any further deadlines in order before attributing later inputs to the timeline.

A sleeping mount must still accept host writes. Add a common scheduling path to `setParam`, `press`, pointer, keys, gestures, HTML and invalidation. No one should have to call `start` after a setting change.

Preserve `src/browser/scene/figure/visibility.ts` and `sleep.ts` behavior. Off-screen time freezes immediately. GPU resources can be released after the existing two-second grace period. Restoration redraws the retained scene before resuming. Font loading, resizing, device recovery and density changes remain reasons to repaint a still figure.

### What a mount reports

I propose adding these to `mountFigure`'s handle and the lower-level `attachFigure` runtime.

| Member | Meaning |
|---|---|
| `inputs` | Normalized declaration |
| `nextWake` | `"never"`, `"next"` or `{ at: tick }` |
| `atRest` | No pending input or model wake |
| `suspended` | Whether playback is suspended by the host |
| `onWakeChange` | Optional callback when the reported scheduling state changes |

A host implementing its own scheduler also needs the next effective deadline, taking repaint and audio into account. Keep this on the lower-level attachment. The figure's own `nextWake` remains intelligible independently of renderer maintenance.

A mount that reports `never` can still need a font repaint. An off-screen mount can still report `next`. The latter describes what will be needed on resumption.

Keep the vocabulary branch's `onCompletedTicks` as a timeline position, with gaps included. Report delivered tick count separately in diagnostics where useful. Clockless mounts have no tick readout.

### React

Keep `<DappleFigure>` and the existing controlled and uncontrolled setting props. Add `renderer`, `reducedMotion` and `onWakeChange` in parity with the imperative mount. Ensure the React module adapter reads the new declaration and `wake` in the same way as the browser loader.

`params` remains the controlled value record. `initialParams` remains initial state. An acknowledged controlled change can redraw a sleeping figure without starting playback. Keep `onParamsChange` and `onEvent` independent of whether a setting asked for notification.

Hide playback controls and frames-per-second readouts when time is absent. For a resting on-request figure show *At rest* when diagnostic transport is visible. For an alarm show *Next at tick 120*. Measure frames per second during active presentation only. An idle display of zero frames per second suggests a problem where there is none.

### Reduced motion

A figure with no time has no autonomous animation. A host might still choose instant scrolling or a less animated control style around it.

For animated figures, expose the preference only if `inputs.motion` is declared. Supply it from the browser preference or an explicit host override and record it for replay. I would fix it for a mount initially, as with `today`.

An on-request figure can jump to a transition's final state and return `never`. A moving demonstration can substitute a sequence of meaningful states. An always-running physical simulation may need a pause control or a designated still moment.

The host cannot infer that skipping ticks is harmless. Reduced motion is a choice the figure must implement, or the host can show an authored still instead.

## 7. What can be concluded from outside

The distinction between the static declaration and the mount's current state is the central benefit of this design.

| Known fact | Safe conclusion |
|---|---|
| Empty declaration | One fixed drawing for the specified figure assets and rendering environment |
| Only seed or date | One fixed drawing per resolved initialization |
| Only ordinary settings | Can render once per combination of settings, without calling `update` |
| No time, with other inputs | No model clock required. Redraw on input |
| No user inputs, with time | An autonomous animation or scheduled display |
| `time: request` | Continuous playback is optional. Rest is possible, never guaranteed |
| `time: always` | The figure needs a continuous simulated timeline while playing |
| No keys | No figure keyboard listener or keyboard claim |
| Keys | An engagement and focus path is required |
| Wheel only | Retain the existing programmatic engagement focus, without adding an ordinary keyboard tab stop |
| HTML actions or placed controls | Preserve their native focus, semantics and keyboard behavior |
| `atRest` | No autonomous model change until another input arrives |
| No sound export | No figure audio engine required |

A figure with no user-facing action inputs can still accept host-controlled settings. The host decides which settings to expose. Similarly, an interactive-looking illustration can be rendered as a still for print, with the lost interactions disclosed where they matter.

### `summary` and accessibility

Keep `summary(model)` as a description of meaningful state. The current implementation in `src/core/activity.ts` reports it after handled interactions and setting changes, with a warning on failure. Preserve that behavior under the new name.

I would additionally let a host query the current summary after initialization or at rest. An animation may change the meaningful result after the input that started it. Avoid publishing a stream of summaries on every tick.

A screen reader can usefully be told:

- The figure's title, description and authored alternative text.
- What controls are available, their labels and their current values.
- Which keys work, and how to engage or leave the figure.
- Whether an animation is playing or paused.
- Meaningful results from the figure, with an authored choice of what to announce.

The presence of a `summary` does not establish that its arbitrary record is good spoken text. A hit name like `tile-H` is a testing identifier. It does not establish a role, accessible name or keyboard equivalent.

SVG can preserve structure and text, and supports [accessible names and descriptive elements](https://www.w3.org/TR/SVG2/struct.html). Those benefits require semantic information. A drawing made entirely of anonymous paths can be as opaque as a bitmap.

### Renderer selection

The owner's earlier question was whether illustrations should indicate a preference for SVG.

I recommend the following manifest distinction.

| Field | Meaning |
|---|---|
| `renderers.targets` | Renderers the author intends to support |
| `renderers.preferred` | Author's choice when several are suitable |
| `renderers.checked` | Renderers verified for specified moments and the current revision |
| Recorded unsupported features | Which features a renderer could not represent, and where |

The last two are evidence. The first two express intent.

Dapple already shares a drawing representation between GPU and SVG. `src/svg/lower.ts` currently retains symbol definitions and uses, with support for some effects including blur and paper. It reports skipped brushed strokes, erase, lighting and various effects including shaders. A drawing can contain raster images and still be representable in SVG, although it won't be entirely vector artwork.

My selection order:

1. Respect an explicit host requirement and report an incompatibility.
2. Honor the author's preferred renderer when it is suitable.
3. For a still drawing supported by SVG, select SVG.
4. For a live figure with verified SVG support, allow the host to choose SVG.
5. Otherwise use GPU when available, or an authored fallback.

A still figure with a GPU-only brush is a good candidate for a prerendered PNG. An interactive diagram with ordinary shapes is a good candidate for live SVG.

A static export cannot replace required HTML controls, custom hit behavior or a changing model. If the host needs only a particular moment, that same figure can supply a static export for it.

I would make unsupported features a failure when verifying a claimed renderer target. The existing exploratory `--svg` export can continue reporting skips. A successful export with omissions is insufficient evidence for automatic selection.

Checking three moments proves support at those moments. A different setting could introduce a shader. Record the scope of checks and retain runtime diagnostics for live figures.

## 8. Migration inventory

These are my proposed declarations for the programs present on main at `ce43a7f`, using the vocabulary branch's terms. The classifications describe intended useful work after migration, rather than counting existing `tick` cases.

In the tables:

- **None**, **Request** and **Always** are the time modes.
- `↓` means `down`, `H` means `hover`, `D` means `drag`, and `hold` means down and up.
- A setting followed by `*` gets `notify: true`. A button is listed separately.
- `seed` means the run's seed. Local constants passed to pure helpers don't count.
- Arrow keys are abbreviated by direction. HTML actions are listed explicitly.

### Examples

| Figure | Time | Other declared inputs | Reason for time |
|---|---|---|---|
| `answer-box` | None | ↓, `answer*` | Verdict and tile selection |
| `bounce` | Request | D, H, keys `r R` | Falling or bouncing. Sleep while held or settled |
| `brushes` | None | `brush pressure strokeWidth wobble paper` | Settings only |
| `creature` | Always | — | Walking, blinking and idle motion |
| `effects` | Always | — | Looping firefly |
| `images` | Request | ↓ | Pending or unfinished badge spin |
| `lamps` | Request | ↓ | Pending or warming lamps |
| `looks` | None | `look` | Setting only |
| `motion` | Always | ↓ | Continuous demonstration loop, in addition to the bell |
| `night-room` | Always | `heights tone lampX`, seed | Run-seeded lamp flicker |
| `orbit` | Request | ↓, keys ↑ ↓, `speed-scale show-orbits focus`, button `reset` | Run while speed scale is nonzero |
| `paint-mixing` | None | — | Still illustration |
| `paint` | None | D, `color` | Stroke geometry comes from the drag |
| `pan-zoom` | None | D, wheel, pinch | Camera changes on input |
| `pendulum` | Always | `length*` | Undamped numerical simulation |
| `regions` | None | `zoom` | Setting only |
| `scale` | Request | ↓ | Move until the beam snaps to its target |
| `shader` | Request | — | Dusk transition finishes at tick 120 |
| `sound` | Request | ↓ | Pending notes, falling balls and bar-highlight deadlines |
| `town-map` | None | D, wheel, pinch, HTML press/link/close | Camera and popups change on input |

**8 no time · 7 on request · 5 always**

Orbit could remain `always` in a minimal migration. I chose `request` because its speed setting has a meaningful stopped state. The sound example's ringing bar can use an alarm for the exact tick its highlight disappears. Its present implementation checks that deadline by polling every tick.

### Gallery

| Figure | Time | Other declared inputs | Reason for time |
|---|---|---|---|
| `busy-square` | Always | D, H, four arrows, `1–5`, seed | Town life and telescope motion |
| `call-of-cthulhu` — backdrop | Always | `progress px py front` | Independent movement and gaze |
| `cavern-saucer` | Request | hold, keys space ↑ `w m`, `seed* sound`, run seed | Title, play and crash run. Game-over state sleeps |
| `coded-and-generated` | None | `show` | Comparison setting |
| `day-and-night` | Always | ↓, H, HTML press, button `reset` | Continuous character and environmental motion |
| `fence-weaving` | Request | D, H, keyboard decision below | Demo, refusal flashes and recurring gusts |
| `fractal-paint` | Request | D, keys `1–4 p c`, `rule* palette*`, button `clear` | Growth generations after a stroke |
| `neon-herbarium` | Request | D, H | Sway while hovered, fades and peeling |
| `night-canal` | None | — | Still illustration |
| `pendulum-lab` | Request | ↓, H, `length* gravity* angle* speed theory sqrtAxis`, buttons `time clear` | Held, timing and free-swing modes, with a result highlight |
| `periodic-trends` | None | ↓, H, four arrows, `property chart arrows` | Selection and inspection |
| `pixel-river-walk` | Request | — | Alarm at each 12-fps drawing boundary |
| `pointer-forest` | Always | H, `marker`, seed | Tree simulation, leaves and periodic sound |
| `powderhorn-atlas-plate` | None | — | Still illustration |
| `powderhorn-picture-book` | Always | D, H, wheel, pinch, HTML press/link/close, `highlight* favourites* favourite* view* season* viewport*`, seed, today | Ongoing street simulation and camera movement |
| `robot-drawing-table` | Request | — | Alarm at each next changed drawing in the timed loop |
| `silhouette-theatre` | Always | D | Continuous braid movement and character response |
| `swiss-water-poster` | Request | `view*` | Interpolate until the view reaches its target |
| `thimble-quay` | Always | ↓, H, `hour* pace weather* folk hints`, button `fireworks`, seed | Weather, town life and effects continue independently of day speed |
| `watercolor-diorama` | Always | ↓, H, seed | Reveal followed by ongoing life and motion |

**4 no time · 8 on request · 8 always**

The following cases deserve explicit decisions.

**Fence weaving.** Its update handles Shift, Enter, Escape, `z`, Backspace and `w`, but the figure exports no key declaration. Those shortcuts presently don't reach it in the browser. I recommend declaring Shift, Enter, `z`, Backspace and `w`, and retaining Escape for the host. This enables existing unreachable behavior and should be reviewed as a behavior change. For strict preservation, omit keys initially.

**Cavern Saucer and Busy Square.** Cavern Saucer's handler also recognizes uppercase `W`, `M` and a `Space` alias that aren't in its current declaration. Busy Square has an Escape branch that can't be reached through the present keyboard policy. Preserve the current allowed keys first. Remove unreachable branches or review additional keys separately.

**Neon Herbarium.** Verify the final sway-to-zero update. Its current moving test can return the previous model when the newly calculated sway reaches zero. An explicit request predicate must agree with the actual terminal state.

**Pixel River Walk and Robot Drawing Table.** Both can run indefinitely by requesting alarms. This is a deliberate optimization over simply declaring `always`. Their next visible change is determined by an authored animation cadence. They are the clearest counterexamples to treating `request` as a guarantee of termination.

### Additional figures in this checkout

| Figure | Time | Other inputs | Treatment |
|---|---|---|---|
| `call-of-cthulhu/relief` | Request | H, hold, `progress` | Move while unwatched, sleep while the pointer holds the light |
| `call-of-cthulhu/stains` | None | Proposed `variant` setting | Replace its use of six consecutive ticks to select six static generated assets |
| `oz-map` | Always | ↓, H, HTML close | Moving travelers and other ambient motion |

The reading page mounts the backdrop more than once. That is one figure with multiple mounts. Its page script also has its own reading progress, audio and reduced-motion behavior outside the figure contract. The two supporting figures are additional programs rather than gallery entries.

`gallery/oz-map` was untracked in the working tree I inspected. Including it gives 21 gallery entries and a gallery distribution of **4 / 8 / 9**.

### What breaks

The migration will expose more than spelling changes.

- The old unrestricted message type and exhaustive switches full of ignored cases must narrow.
- Separate `keys`, `gestures` and `params` exports move into `inputs`.
- Settings that currently reset or transform the model need notification explicitly.
- Replay can no longer inject undeclared keys, pointer phases or HTML action families.
- Existing numbered inputs files for clockless figures lose their incidental time axis.
- Code that stamps an action with the last observed tick needs review.
- Initial targeted inputs acquire a valid hit scene.
- Code relying on repeated `draw` calls for effects, logging or audio must be corrected.
- Hosts that use an always-advancing tick callback to notice setting changes need to use the existing event and setting callbacks.
- Capture, checkpoint, comparison, gallery still generation and example verification currently assume a numbered timeline.

I would retain the newly chosen terms **tick**, **inputs file** and **summary**. A tick still advances simulated time. The inputs file may now consist entirely of actions. `summary` still describes the meaning of state. It gains no scheduling responsibility.

## 9. A checkable build order

| Step | Change | Acceptance check |
|---|---|---|
| 1 | Introduce the declaration validator and manifest mirror, with an explicit legacy adapter | Existing programs still run. Invalid declarations fail identically in all loaders |
| 2 | Introduce narrowed message and capability types | Type fixtures reject undeclared cases, wrong setting values, incorrect button names and broad entry annotations |
| 3 | Implement shared dispatch enforcement and migrate declarations | Browser, programmatic runner and CLI agree on accepted messages. Existing interaction verdicts survive |
| 4 | Implement no-time runs and sequence capture | All eight clockless examples work from ordered actions. No ticks or repeated animation callbacks occur |
| 5 | Implement the pure wake query and simulated scheduler | Browser and headless traces agree for interrupted transitions, deadline cancellation and sparse ticks |
| 6 | Decouple sound and finish the capture index | A clockless button plays once, scheduled voices arrive on time, sheets and animations preserve holds |
| 7 | Migrate motion and gallery moments | Compare existing named images and audio at the same simulated positions. Review intentional differences |
| 8 | Complete mount, React, reduced-motion and renderer selection | Exercise controlled settings, visibility, restoration, keyboard focus, HTML controls, SVG fallback and manifest checks |
| 9 | Remove legacy acceptance | An undeclared figure is genuinely empty. Documentation and examples teach only the new contract |

The transitional adapter must be explicitly versioned. Treating all missing declarations as legacy forever would destroy the empty-declaration guarantee.

The implementation crosses the three module readers named in the repository instructions, plus `src/headless/sketch-types.ts`, both runtimes, the pointer and engagement wiring, parameter validation, the recorder and CLI consumers. Documentation changes belong in `facts/` before regeneration.

### Verification that matters

I would use the existing examples as regression fixtures, with several small new tests.

- **Stillness.** Count `init`, `update`, `draw` and animation callbacks on a visible input-free figure. Cause a resize and font invalidation. Confirm a repaint without a tick.
- **An interrupted dip.** Press again halfway through, then suspend and resume. Compare the browser recording, replay, named intermediate images and final state.
- **A sparse alarm.** Request tick 36,000, cancel it in one run and let it fire in another. Confirm the actual tick deliveries, `t`, random sequence and absence of intermediate integration.
- **Hits.** Target the initial drawing, a drawing changed by a previous action and a moving drawing during catch-up. Compare hit names and resulting images.
- **Sound.** Play an immediate note without time and a future note while the figure is asleep. Check onset and duration in the waveform.
- **A never-ending request.** Exercise a repeating gust or drawing cadence. Confirm that bounded runs finish exactly and until-rest produces a useful diagnostic.
- **Accessibility and renderer selection.** Inspect focus order, native button behavior and accessible names. Rasterize supported SVG moments and compare them with GPU images. A deliberately unsupported effect must prevent a clean renderer check.

Keep the examples check's two deterministic runs, warning checks, engagement checks and terminal snapshot requirement. Extend it to sequences. Inspect actual resulting images for rendering changes. Run GPU work serially using the existing wrapper.

## 10. Questions for the owner

These are the decisions I would want settled before implementation.

| Question | My recommendation |
|---|---|
| Should a setting be an input even when its only consumer is `draw`? | Yes. Count it once in `inputs.params`, with `notify` only when its edit needs `update`. |
| Should the seed and today's date require declarations? | Yes. Otherwise an apparently fixed figure can vary between renders. |
| Should `request` cover indefinite, intermittent animation? | Yes. Make `atRest` a separate runtime fact. |
| Should simulated time advance during visible sleep? | Yes for timed figures. Preserve absolute timing and skip delivery. Freeze when paused or off screen. |
| Should an action file automatically wait for the animation it starts? | Yes for sequences, with explicit advances and a bounded rest operation. Use timelines for overlapping actions. |
| Should ordinary clicks have a dedicated declaration? | Yes, alongside immediate `down` and raw drag handling. Preserve existing down behavior during migration. |
| Should presentational transitions be a new drawing feature? | Defer them. Test native button styling and on-request motion first. |
| Should a figure select its renderer? | Let it declare targets and a preference. The host selects using those and verified support. |
| Should the manifest mirror be editable? | Generate it. Keep authored descriptive information, moments and renderer intent alongside it. |
| Should Fence weaving acquire its currently unreachable keys? | Yes, separately from mechanical migration, preserving the host's Escape behavior. |

## 11. Tests with bare agents

I would run three small probes before committing the names and shapes. These are proposed experiments, not results.

Use fresh agents with no repository history, opaque identifiers, randomized task order and no access to candidate answers. Collect their first response before clarification. Keep production and comprehension groups separate. Record the prompts and outcomes in the experiment history if the probes are run.

### Probe A — producing the declaration

Give a bare agent this task:

> Program Q7 draws a diagram. Moving over a region highlights it. Pressing a region selects it. The two arrow keys change the selection. A control changes the caption size. Nothing changes while the person does nothing. A page embedding Q7 needs to learn these facts before starting it. Design the smallest declaration you would expect to find in Q7.

Use variants with a fixed illustration, a draggable object and a control that starts an animation.

Record the spontaneously produced export name, grouping of settings and interactions, pointer vocabulary, and whether the agent represents the absence of time. Compare them to `inputs` and the proposed pointer families.

### Probe B — understanding a wake request

Show one group the proposed `wake` vocabulary and another an equivalent `subscriptions` vocabulary. Use identical, minimal type descriptions and no explanatory example.

> Q7 receives an action at position 12. Its next four changes occur at successive positions. It then changes once more at position 300. Describe what Q7 must provide, what the surrounding program calls, and what information reaches Q7 at position 300. What happens if an action at 80 removes the last change?

Score absolute versus relative time, cancellation, message count, the meaning of `t`, and the distinction between waiting and finishing. If either group systematically mistakes the return value for a delay, the alarm spelling needs work.

### Probe C — authoring and reading a recipe

Give agents a small figure contract and an example containing only an ordinary input. Avoid examples that reveal the distinction being tested.

> Obtain three images of Q7. The first shows its initial state. In the second a named control has just been activated. The third shows the result after the resulting movement has finished. Q8 has the same control and changes immediately. Describe the files and commands you would use for both. A publisher needs to reproduce just the third image later. What information should it keep?

Test whether agents invent a duration for Q8, understand snapshots versus inputs, discover the sequencing rule and express a reusable moment. Repeat with a program that changes periodically forever.

I would prioritize errors that cause plausible-looking but incorrect replay over differences in naming preference.

---

*Scope of this design.* I inspected main, the vocabulary branch's public spellings, both runtimes, the input and capture paths, and the example and gallery sources. The classifications, API shapes, scheduling rules and migration choices are my proposals for review. I made no repository changes, rendered no figures and ran no agent experiments. The proposed classifications still need the replay and image verification described above.