---
title: "canvas-loop: strict development diagnostics"
status: implemented
workstream: canvas-brushes
issues:
  - ../../../issues/closed/code-quality/2026-11-22-canvas-loop-examples-keep-ticking-when-idle.md
---
# canvas-loop: strict development diagnostics

Agents write canvas-loop sketches and make the same mistakes again and again.
This plan moves teaching out of `canvas-loop/TEA.md` and into diagnostics that
fire at the mistake and name the fix. It makes headless runs stricter than the
browser. Warnings are advisory: `cli run` prints them in a closing summary and
exits 0, and exits 1 only on an error line or a failed run. It adds an
end-of-run idle summary that names the model fields that keep changing, and a warning when
the sound budget drops a voice. It documents that a held key sends one
`keydown`, moves the `Msg` exhaustiveness lint into the plugin's recommended
config, and fixes the gallery examples that stricter runs would fail.

**Issues addressed:**
- `issues/code-quality/2026-11-22-canvas-loop-examples-keep-ticking-when-idle.md`
  (six examples tick while idle). Track 6 fixes it.
- Related, not closed: `issues/features/2026-11-22-canvas-loop-idle-and-static-redraw.md`.
  Its remaining item is render-bundle replay, which this plan does not touch.
- Related, not closed: `issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md`.
  This plan is one input to it.
- Searched `issues/*/` file names and bodies for "idle", "repeat", "keydown",
  "voice budget", "dropped", "exhaustive", "same-drawing", "static redraw",
  "keeps ticking". No other open item matches.

## Design

No design section: this is development tooling for sketch authors (agents and
the boxholder). It changes run output and exit codes. It does not change what a
person sees in a published figure or in the box.

## Smallest fix and budget

**Smallest fix.** Lower `SAME_DRAWING_FRAMES` and `STATIC_WEIGHT` for every
run, and fix the six examples. This fails on two counts. The browser
development pages run without end, so one lower threshold there warns on long
sessions that the boxholder did not ask to make stricter ("We can be more
strict on runtime warnings when doing dev runs"). And a warning that only
reaches the transcript still lets an agent skip it: the head-to-head build logs
hold one warning, which no agent acted on
(`research/agent-doc-compression/diagnostics-inventory.md:7`). The boxholder
chose advisory warnings over a failing exit code, so the plan puts them where
the agent reads next: a closing summary on stderr after the transcript path,
and the field names in the warning text.

**Chosen design: six tracks.**
1. Strict limits for headless runs; `cli run` lists every warning in a closing summary and exits 1 only on an error line.
2. End-of-run summary, and the model fields that changed on idle redraws.
3. `keydown`: document the existing one-per-press rule; no new field.
4. Voice-budget drop warning, headless and browser development.
5. `switch-exhaustiveness-check` in `configs.recommended`.
6. Fix the gallery examples that strict runs fail.

**Estimate (additions plus deletions).**

| Track | Source and tests | Authored docs | Generated |
|---|---|---|---|
| 1 Strict limits, closing summary, exit code | 170 | 14 | 0 |
| 2 Summary and fields | 260 | 10 | 0 |
| 3 `keydown` one per press | 50 | 6 | 0 |
| 4 Voice drop warning | 110 | 4 | 0 |
| 5 Lint in recommended | 80 | 10 | 0 |
| 6 Examples and tail check | 220 | 8 | 0 |
| **Total** | **about 890** | **about 54** | **0** |

Not a BIG CHANGE.

**Spread of changed signatures.**
- `SameDrawingWatch` constructor (gains limits): 2 source sites
  (`canvas-loop/src/browser/scene/surface.ts:127`,
  `canvas-loop/src/headless/scene/surface.ts:112`) and 3 in
  `canvas-loop/test/scene/same-drawing.test.ts` (lines 12, 116, 126).
- `FrameSurface.finish()` keeps its signature; the headless surface adds one
  call inside it.
- `RunResult` gains `warnLines`. Readers of `RunResult` today: `cli/main.ts`
  (`reportResult`), `examples-check.ts`, `beebox/src/cli/commands/figure/run-one.ts`,
  and the GPU run tests. An added field breaks none of them.
- `RuntimeDeps` (browser engine) gains `costWarnings?: boolean`: one
  constructor site, `canvas-loop/src/browser/scene/figure/start.ts:150`.
- `Msg` does not change.

## Stated preferences this plan trades against

- Boxholder: "diagnostics all sound good" (the inventory's top candidates).
- Boxholder: "We can be more strict on runtime warnings when doing dev runs."
- Memory "bias toward strict": strict by default, fail closed. The strict part
  here is the limits (headless runs warn sooner) and the exit 1 on error-level
  lines. The boxholder decided warnings are advisory ("advisory warnings are
  fine"), so no warning fails `cli run`.
- Memory "minimize invented concepts": two threshold sets (browser development,
  headless) is a second tier. The boxholder asked for it, and run length is the
  reason (Track 1). No per-sketch suppression: that would be a third tier and
  would teach agents to silence the warning.
- `canvas-loop/AGENTS.md`: "`examples:check` ... fails on a warning". Every
  example must stay clean under strict limits, so Track 6 is required.
- Precedent: `beebox/docs/implemented-plans/canvas-loop-idle-redraw-warning.md`
  chose "one fixed threshold, said once per run, no configuration". This plan
  keeps "once per run" and "no configuration". It adds a second fixed set for
  headless runs.
- Out of scope by the brief: writes to `globalThis` in `draw` (the measuring
  harness caused them).

## What already exists

- **Same-drawing watch.** `canvas-loop/src/scene/same-drawing.ts:12-16`:
  `export const SAME_DRAWING_FRAMES = 60;` and `export const STATIC_WEIGHT = 400;`.
  `drew()` (`:201`) returns warnings; idle at `:219`
  (`if (!this.#saidIdle && idle.count >= SAME_DRAWING_FRAMES)`), static at
  `:241` (`if (total(parts.values()) < STATIC_WEIGHT)`) and `:246`
  (`if (run.count + 1 < SAME_DRAWING_FRAMES) return out;`). The watch already
  receives `model` and `params` (`:201`), and counts redraws from a new model
  in `idle.models` (`:218`). Reuse; extend.
- **Headless wiring.** `canvas-loop/src/headless/scene/surface.ts:112`
  `readonly #same = new SameDrawingWatch();` and `:151-154` `sameDrawing(...)`.
  The runner calls it every frame: `canvas-loop/src/headless/tea-runtime/runner.ts:200`
  `this.#recorder.recordCostWarnings(this.#surface.sameDrawing({ frame, model, params }));`.
  End of run: `runner.ts:157` `this.#surface.finish();`, which runs
  `canvas-loop/src/headless/scene/surface.ts:200-203` (off-canvas warnings,
  `--timing` summary). Reuse `finish()` for the summary.
- **Browser wiring.** `canvas-loop/src/browser/scene/surface.ts:127`
  `this.#same = d.costWarnings === true ? new SameDrawingWatch() : undefined;`
  and `:188` logs each warning as `level: "warn"`. `costWarnings: true` is set
  by the playground (`canvas-loop/src/browser/app/playground.ts:149`), the live
  page (`canvas-loop/src/browser/live-page.ts:60`), and Bee Box figures in a
  Vite dev build (`beebox/src/frontend/src/components/FigureView/FigureMount.tsx:83`
  `costWarnings: import.meta.env.DEV`). A published figure leaves it off.
- **Run result.** `canvas-loop/src/headless/recorder/frame-recorder.ts:21-22`:
  `/** Cost warnings (the renderer's work over budget), for the CLI to print; they are in the transcript too. */ warnings: string[];`.
  Only `recordCostWarnings` (`:131-134`) feeds it. Other `warn` lines (faint
  marks, off-canvas, text overlap, the sketch's `console.warn`) go through
  `recordLog` (`:70-73`) and reach only the transcript.
- **CLI exit.** `canvas-loop/src/headless/cli/main.ts:62-67`: `reportResult`
  prints each warning as `warning: ...` and sets
  `if (result.errors.length > 0) process.exitCode = 1;`. Warnings never set the
  exit code. Ran all six idle examples for 600 frames: each printed one idle
  warning and exited 0 (`scratch/dev-diagnostics/run-six.out`).
- **examples:check.** `canvas-loop/src/headless/examples-check.ts:41-47`:
  `const FRAMED_LOG = /^\*\*\[frame \d+\]\*\* (?:warn|error): /u;`; any such
  transcript line fails the example. Runs only to the events file's last
  frame (`:61-67`).
- **Box figures.** `beebox/src/cli/commands/figure/run-one.ts:94` calls
  `teaRun`. It reports `warnings` from `undeclaredCardParams` only (`:89`), not
  `result.warnings`. Strict limits reach box figure transcripts; the exit code
  of `bbx figure run` does not change.
- **Keys.** `canvas-loop/src/browser/canvas-dom.ts:56-61`:
  `const onKeyDown = (e: KeyboardEvent): void => { if (e.repeat) return; ...`.
  The browser already drops auto-repeat. `git blame` dates the line to
  `d106f4473` (2026-11-15). This is the only browser key path:
  `wireInput` (`canvas-dom.ts:18`) is called only at
  `canvas-loop/src/browser/mount.ts:157`, and `runtime.key(` has no other
  caller (searched `src/` for `runtime.key\|\.key({`). Headless keys come only
  from events files: `canvas-loop/src/headless/tea-events.ts:9`
  `{ frame: number; type: "keydown" | "keyup"; key?: string }`. `Msg`:
  `canvas-loop/src/core/tea.ts:160` `| { type: "keydown"; key: string }`.
  TEA.md (`:80`) shows the same type and does not say that repeats are dropped
  (searched TEA.md for "repeat": no hit about keys).
- **Voice budget.** `canvas-loop/src/core/sound/voice.ts:280`
  `add(voices: readonly Voice[], frame: number): { added: Voice[]; dropped: Voice[] }`.
  Headless logs each drop at `log` level: `runner.ts:223-225`
  `` `sound dropped "${voice.id}"${voiceDetail(voice)}: ${MAX_SAME_SOUND} of the same sound or ${MAX_SOUNDING} in all were already sounding` ``.
  The browser discards `dropped`: `canvas-loop/src/browser/runtime/engine.ts:299`
  `this.#waiting.push(...this.#score.add(sound(this.#model, this.#params), frame).added);`.
  The engine does not know `costWarnings` (`RuntimeDeps`,
  `canvas-loop/src/browser/runtime/engine-types.ts:69-87`, has no such field).
- **Lint.** `canvas-loop/src/eslint/plugin.ts:17-21`: "One part of the
  discipline is NOT in it: the type-aware
  `@typescript-eslint/switch-exhaustiveness-check` ...". `configs.recommended`
  is at `:220-231`. The rule is wired separately in
  `canvas-loop/eslint.config.ts:24-40` (`teaExhaustiveness`, files
  `src/examples/**/*-tea.ts` and `test/gpu/*/*-tea.ts`). The shared preset
  already applies the same rule with the same options to `src/**/*.{ts,tsx}`
  (`personal-vibe-check/preset/global-overrides.ts:40` and `:71-78`).
  Consumers of `configs.recommended`: only `canvas-loop/eslint.config.ts:22`
  (searched the repo for `canvas-loop/eslint` and `configs.recommended`,
  excluding `node_modules`).
- **Runtime check for a missing case.** `runner.ts:280`
  `if (next === undefined) throw new UnhandledMsgError({ msgType: msg.type });`.
  It catches a switch with no `default` that misses a case. It cannot catch a
  `default: return model` that hides a case. The lint catches both.
- **Idle examples.** `cli run src/examples/<name>-tea.ts --events ... --frames 600`
  (run 2026-11-22, `scratch/dev-diagnostics/run-six.out`):
  bounce frames 110–170, images 67–127, lamps 108–168, scale 202–262, shader
  120–180, sound 96–156. Scale's frames differ from the issue's (132–191); the
  example changed since it was filed. The other eleven examples gave no
  warning at 600 frames (`scratch/dev-diagnostics/run-all.out`).

## Prior art (external)

No decision here depends on an external premise except the ESLint flat-config
behaviour in Track 5, and that track uses the same mechanism that
`canvas-loop/eslint.config.ts:24-40` uses today (a block that sets
`parserOptions.projectService` and the rule, relying on the preset's
registered `@typescript-eslint` plugin). No search was needed.

## Ontology

- **Development run** (existing idea, now named): a run that shows warnings.
  Two kinds:
  - **Headless run**: any `teaRun` call (`runner.ts:363`): `cli run`,
    `examples:check`, `bbx figure run`, tests. Uses **run limits**.
  - **Development page**: a browser figure with `costWarnings: true` (the
    playground gallery, `cli page` live pages, Bee Box figures in a Vite dev
    build). Uses **page limits**.
  A published figure is not a development run and shows nothing.
- **Same-drawing limits** (new, `SameDrawingLimits`): `{ idleRedraws, staticRedraws, staticWeight }`.
  Two constants: `PAGE_LIMITS` (60, 60, 400: today's values) and `RUN_LIMITS`
  (10, 30, 100). Not a user setting.
- **Idle redraw** (existing, `same-drawing.ts:186-187`): a redraw from a new
  model or params whose drawing stays within `STILL_EPSILON` of the drawing
  before it.
- **Static part** (existing, `same-drawing.ts:188-189`).
- **Changing field** (new): a path into the model (`t`, `ball.vy`,
  `litAt.b`, `balls[2].y`) whose value differs between the two models of an
  idle redraw. Found by a structural diff, depth 3, at most 4 paths per redraw.
  A diff that finds no path means `update` returned a new object equal to the
  old one; the message says so.
- **Idle summary** (new): one `log` line at the end of a headless run with the
  idle redraw count, the longest run, and the changing fields. Not a warning.
- **Warn line** (existing transcript entry, `level: "warn"`); `RunResult.warnLines`
  (new) lists all of them. Advisory: printed, summarized, exit 0.
  `RunResult.warnings` keeps its meaning: cost warnings only.
- **Error line** (existing transcript entry, `level: "error"`, from the
  sketch's `console.error`); `RunResult.errorLines` (new). `cli run` exits 1
  when there is one.
- **Voice drop** (existing: `dropped` from `Score.add`).
- No new message type and no `repeat` field.

## Tracks / scope

### Track 1: strict limits for headless runs; warnings are advisory

**What.** The same-drawing watch takes its limits from its creator. Headless
runs use `RUN_LIMITS`; development pages use `PAGE_LIMITS`. `cli run` prints
every `warn` line, then a closing summary line, and exits 0. It exits 1 when
the run threw or the sketch logged a `console.error` (an `error` line), after
it writes all frames and the transcript. There is no flag: a warning never
changes the exit code.

**Why.** At 60 redraws, a default `cli run` (120 frames,
`main.ts:189` `fallback: 120`) needs half its length idle before the warning
fires, and an events file of under 60 frames never sees it. Measured at each
example's scripted length (`scratch/dev-diagnostics/calibrate.out`): images had
32 idle redraws (longest run 19), sound 64 (longest 34), lamps 21; none warned.
A warning that comes before the transcript path is easy to miss: the CLI
prints the transcript path last (`main.ts:65-66`).

**Why advisory.** The boxholder decided that warnings are fine to leave
advisory ("advisory warnings are fine"). A warning can name a real choice
(fixed art beside motion, a model that must change each tick), and a nonzero
exit would make agents treat the run as failed and skip looking at the
frames. So the CLI ends with a closing line that counts the warnings, after the
transcript path, and the idle warning names the fields. `examples:check` still fails on any warning, so the
gallery stays clean. An `error` line (a sketch's `console.error`) is a bug the
author logged on purpose, so it fails the run, as a thrown step does.

**Why the page limits stay as they are.** A development page runs without
end; a headless run is short and scripted. Limits sized for 120 frames would,
on a page, warn on any session long enough to hold 30 redraws of 100 static
nodes. The browser also logs to the console, where no exit code exists.

**Direction.**
- `same-drawing.ts`:
  ```ts
  export interface SameDrawingLimits { readonly idleRedraws: number; readonly staticRedraws: number; readonly staticWeight: number }
  export const PAGE_LIMITS: SameDrawingLimits = { idleRedraws: 60, staticRedraws: 60, staticWeight: 400 };
  export const RUN_LIMITS: SameDrawingLimits = { idleRedraws: 10, staticRedraws: 30, staticWeight: 100 };
  constructor(limits: SameDrawingLimits)
  ```
  Replace `SAME_DRAWING_FRAMES` and `STATIC_WEIGHT` with the limits at `:219`,
  `:241`, `:246`. The constructor argument is required, so each caller chooses.
- `headless/scene/surface.ts:112`: `new SameDrawingWatch(RUN_LIMITS)`.
  `browser/scene/surface.ts:127`: `new SameDrawingWatch(PAGE_LIMITS)`.
- `frame-recorder.ts`: `RunResult.warnLines: string[]` (every `log` entry with
  `level === "warn"`) and `RunResult.errorLines: string[]` (every `level ===
  "error"`, the sketch's `console.error`, `frame-recorder.ts:221`), in
  transcript order, built in `writeOutput` (`:191-210`). Together they match
  what `examples:check` fails on (`examples-check.ts:41` matches `warn|error`).
  The gallery keeps its separate `(unhandled)` input check (`:42`).
- Idle redraws that sounded do not count. A redraw whose fold added a voice
  (`Score.add(...).added` non-empty, `runner.ts:217`) is not an idle redraw:
  the model change had an effect a person hears. `drew` gains
  `sounded: boolean`; the headless runner passes it from `#collectSound`, and
  the browser engine from its own `#collectSound` (`engine.ts:299`). This keeps
  a step sequencer with a still drawing quiet when each step plays a note.
- `cli/main.ts`: `reportResult` prints `warnLines` (not `warnings`) as
  `warning: ...`, and each `errorLines` entry as `error: ...`. When there are
  any warnings it ends with
  `N warnings (advisory; frames and transcript are written)`. It sets
  `process.exitCode = 1` when `errors` or `errorLines` is not empty, as
  `errors` does today (`:62-67`). No new flag.
- Why 10, 30 and 100. The figures below come from
  `scratch/dev-diagnostics/calibrate.out`, a probe that wraps
  `SameDrawingWatch.drew` and runs each example at its scripted length. They
  are leads, not proof of where the watch fires: the probe compares each
  redraw with the one before, exactly, without controls, while the watch
  compares with the start of a run, within `STILL_EPSILON`, with controls, and
  keeps only parts unchanged across the whole run (`same-drawing.ts:182-190`).
  Its 600-frame `maxRunAt` figures also carry counts over from the scripted
  run. The real figures come from `examples:check` after Track 1's first chunk;
  Track 6 fixes every example it reports.
  - Idle 10: no example outside the six has an idle run over 1 (paint: 3
    single idle redraws, field `wet`). The six reach 9–34 at scripted length.
    An idle redraw is never needed: the sketch can return the same model. A
    run of 10 (a sixth of a second) leaves room for a transient.
  - Static 100 for 30 redraws: no example reaches 200 in the probe. At
    scripted length the probe gives sound 141 static for 63 redraws (expected
    to warn), scale 108 for 29, night-room 171 for 17 (31 frames), answer-box
    121 for 3. Scale and night-room are close enough that the real watch may
    differ either way (UNVERIFIED until the first chunk runs).
    100 is about a dial of 60 ticks and 12 numerals: art worth a picture.
    30 redraws (half a second) ignores a short flash after a click.
- Docs: `canvas-loop/README.md:40-52` and `:86-90` (warnings print in a
  closing summary and exit 0; an error line exits 1); `canvas-loop/AGENTS.md`
  loop step 2 (a run with warnings exits 0 and lists them; read them);
  TEA.md Performance (`TEA.md:1074` "A run warns after 60 redraws" becomes
  "`cli run` warns after 10 such redraws; a development page after 60", and the
  same for static parts).

**How legitimate animation avoids it.** A continuous animation (a clock with a
sweeping hand, a particle field) changes its drawing at every redraw, so it has
no idle redraws; its moving parts are not static parts. Its fixed art (the
dial) goes in a `v.picture`, and a placed picture weighs nothing
(`same-drawing.ts:26`). A drawing that changes in steps (a seconds display, a
metronome flash) stores the step (`Math.floor(t)`), not `t`, so `update`
returns the same model between steps. A model that changes only to play
sound (a sequencer) sounds on those redraws, so they do not count. Fixed art
of 100 or more nodes beside one moving dot does warn: that is the case the
static warning exists for, and a picture is the fix (TEA.md:1076-1080). There
is no per-sketch switch to silence the watch.

**Vocabulary lock-ins.** `SameDrawingLimits`, `PAGE_LIMITS`, `RUN_LIMITS`,
`RunResult.warnLines`, `RunResult.errorLines`, `drew({ ..., sounded })`.

**Depends on.**
- Only cost warnings reach `RunResult.warnings`: `recordCostWarnings`
  (`frame-recorder.ts:131-134`) is the only push to `#costWarnings` (searched
  the file for `#costWarnings`: lines 62, 133, 208).
- Every `warn` entry passes through `recordLog` (`frame-recorder.ts:70-73`):
  `recordCostWarnings` calls it (`:132`), the headless surface calls
  `this.#o.host.recordLog` for faint, limit and off-canvas warnings
  (`headless/scene/surface.ts:131` notes, `:163` shader prepare, `:201`
  off-canvas, `:215` faint, `:223` loop limit), and `patchConsole` routes
  `console.warn` to it (`frame-recorder.ts:220`). So `warnLines` built from entries sees them all.
- Warnings do not set the exit code today: `main.ts:66`, and the run of the six
  examples exited 0 with a warning (`scratch/dev-diagnostics/run-six.out`).
  This plan keeps that for warnings.
- Both `SameDrawingWatch` constructions: searched `src/` and `test/` for
  `SameDrawingWatch(`: `browser/scene/surface.ts:127`,
  `headless/scene/surface.ts:112`, `test/scene/same-drawing.test.ts:12,116,126`.

**First implementation chunk.** Add `SameDrawingLimits`, both constants and
the required constructor argument; pass `RUN_LIMITS` and `PAGE_LIMITS` at the
two sites; update `same-drawing.test.ts` to use `RUN_LIMITS.idleRedraws`
where it used `SAME_DRAWING_FRAMES`, and add one test that `PAGE_LIMITS` stays
quiet at 59 idle redraws where `RUN_LIMITS` warns at 10, and one that idle
redraws with `sounded: true` do not count. Run the canvas-loop suite and
`examples:check`; record which run tests and examples now warn (see Failure
modes and Track 6).

### Track 2: end-of-run summary, and the fields that keep changing

**What.** The idle warning names the model fields that changed. At the end of
a headless run, one `log` line reports idle redraws and static parts at any
run length, below the warning limits too.

**Why.** "Return the same model" does not say which field to fix. The probe
found the field at once in five of the six examples (`ball.vy`, `t`, `frame`,
`frame`, `tilt`). In the sixth (shader) no field differs: `update` builds
`{ dusk: ... }` anew each tick (`canvas-loop/src/examples/shader-tea.ts:19`),
so the right message is "a new model equal to the old one". A short events
run (bounce: 9 idle redraws at its scripted length) shows the pattern before
it reaches the limit.

**Direction.**
- In `drew`, on an idle redraw with `last.model !== a.model`, diff the two
  models. Walk only plain objects (prototype `Object.prototype` or null) and
  arrays, by own data properties read with `Object.getOwnPropertyDescriptor`,
  so no getter runs. Compare numbers, strings, booleans, null and undefined
  with `Object.is`. Compare any other value (a `Map`, a typed array, a class
  instance) by identity, and name its path when the identity differs. Stop at
  depth 3 and compare the values there by identity too. Collect at most 4
  paths and stop after 10,000 visited values. The walk does not use
  `sameData`: `sameData` compares a `Map` by its enumerable keys
  (`scene/recorder/pictures.ts:45-56`), so two different `Map`s look equal,
  and it recurses without a depth bound. Results have three kinds: paths
  found; "no difference" (the walk finished and found none: a new model
  equal to the last); and "not compared" (the cap was hit before any path).
  Only "no difference" gives the "return `model` itself" advice.
- Count separately from warning. The watch keeps run-wide counters (idle
  redraws, longest idle run and its frames, field counts, longest static run
  and its weight) that keep counting after both warnings have fired. Today
  `drew` returns early once both are said (`same-drawing.ts:213`); headless
  removes that early return so the summary sees the whole run. The browser
  keeps it (no summary, and comparison costs on long sessions).
- Idle warning text gains: `` Changing: `t` (32 of 32 idle redraws). `` or
  `` `update` returned a new model equal to the last one; return `model` itself. ``
  When a changing path ends in `t` or `frame`, it also gains: "To keep when
  something started, set a flag in the click and stamp `msg.frame` in the
  next `tick`." Redraws for new params only (`idle.models === 0`,
  `same-drawing.ts:222`) get neither field text nor this sentence.
- New `summary(): string[]` on the watch. One line when there were idle
  redraws:
  `` idle: 32 of 80 redraws drew the same drawing (longest run 19, frames 61–80); changing: `t` (32). `` 
  One line when static parts of at least `staticWeight` stayed for 2 or more
  redraws in a row but the warning did not fire:
  `` static: 108 nodes, glyphs and points stayed the same for 29 redraws (frames 60–89), most in ...; a `v.picture` keeps them. ``
  Nothing when there is neither.
- `headless/scene/surface.ts` `finish()` writes each summary line with
  `this.#o.host.recordLog({ level: "log", message })`. The browser has no end of
  run and gets no summary; its warnings gain the field names.

**Vocabulary lock-ins.** "changing field" in messages as `` changing: `path` ``;
`SameDrawingWatch.summary()`.

**Depends on.**
- `drew` receives the model: `same-drawing.ts:201`
  `drew(a: { frame: number; scene: Scene; controls: readonly unknown[]; model: unknown; params: unknown })`,
  and keeps the last one in `#last` (`:192`, `:204`).
- Headless calls `finish()` once after the last frame: `runner.ts:150-157`.
  A run that throws skips `finish()` (`runner.ts:161-163`), so a failed run has
  no summary. Accepted: the error is the message that matters then.
- Models are deep-frozen plain data in headless runs (`runner.ts:175`
  `if (name !== "draw") deepFreeze(result);`), so the diff reads no getters
  that change state. In the browser the engine freezes too
  (`engine.ts:375` `this.#model = frozen(next);` after each fold).
- The probe's diff found the fields above: `scratch/dev-diagnostics/calibrate.ts`
  (depth 3), output `calibrate.out`.

**First implementation chunk.** The diff function and the field text in the
idle warning, with unit tests in `test/scene/same-drawing.test.ts`: a model
`{ t }` that changes names `` `t` ``; a nested `{ ball: { vy } }` names
`` `ball.vy` ``; a new equal object gives the "equal" text; two models whose
`m` holds different `Map`s name `` `m` ``; a 20,000-element array of changed
values gives "not compared" when the cap is hit first; a params-only idle run
gets no field text; a run that idles again after both warnings fired counts
those redraws in the summary.

### Track 3: `keydown` is one per press

**What.** Document that a held key sends one `keydown` and no repeats. Add no
`repeat` field.

**Why.** The brief asked for `repeat` "so authors don't hand-roll latches".
The browser already drops repeats (`canvas-dom.ts:57` `if (e.repeat) return;`),
since 2026-11-15. So a `repeat` field would always be `false`. The physics
build's latch (`spaceHeld`, "a Space keydown seen and its keyup not yet: later
keydowns are repeats") guarded against repeats that never arrive. The docs do
not say so. Passing repeats with `repeat: true` instead would change every
existing sketch that toggles on a key (it would then toggle at the OS repeat
rate) and would make a recorded session depend on the machine's repeat rate.

**Direction.**
- `canvas-loop/src/core/tea.ts:160`: doc comment
  `/** One per press: a held key does not repeat. For a held action, keep the key down from keydown to keyup and act on tick. */`.
- TEA.md `## The \`Msg\` union` (`:68-84`): the same sentence after the union.
- A browser test that a `KeyboardEvent` with `repeat: true` reaches no
  `keydown` (no test pins this today: searched `test/browser` for `repeat`;
  the one hit is about page names).
- Headless events can express what the browser cannot: two `keydown`s of one
  key with no `keyup` between. Today both dispatch
  (`tea-events.ts:116-124` parses each; `runner.ts:306-308` sends each). Make
  `parseTeaEvents` reject it: `` frame 40: a second "keydown" of " " before its "keyup"; a held key sends one keydown `` (an `EventScriptError`, as the parser's other errors). Then scripted runs and the browser agree.

**Vocabulary lock-ins.** None.

**Depends on.** The single browser key path (see What already exists, Keys).

**First implementation chunk.** The doc comment, the TEA.md sentence, the
parser check, and the two tests. This departs from the brief's wording (no
`repeat` field); the boxholder confirmed that choice ("let's not get fancy
with key repeats").

### Track 4: warn when the voice budget drops a voice

**What.** The first drop in a run is a warning, in headless runs and in
development pages. Later drops stay as they are (headless `log` line; browser
nothing). A headless run with drops ends with one `log` line counting them.

**Why.** Headless logs a drop at `log` level (`runner.ts:224`), which neither
`examples:check` nor `cli run` treats as a problem. The browser discards it
(`engine.ts:299`). The budget drops a voice when 4 of one sound start within
15 frames (TEA.md:910, "when 4 kept voices of the same sound, or 16 in all, start within 15 frames"), which means the sketch
sounds faster than TEA.md's rule "Space repeated sounds at least 4–6 frames
apart". So a drop is the mistake the rule describes.

**Direction.**
- `Score.add` (`voice.ts:280-320`) already computes `now` and the same-sound
  count for each voice (`:305-306`). Return the reason with each drop:
  `dropped: { voice: Voice; cap: "same" | "all" }[]`. Callers of `add`:
  `runner.ts:217`, `engine.ts:299`, and `test/core/sound/voice.test.ts`.
- Headless (`runner.ts:223-225`): for the first drop of the run,
  `recordLog({ level: "warn", message })` with, for `cap: "same"`:
  `` sound "knock-12" (starts frame 100) dropped: 4 voices of the same sound already start within 15 frames of it. Return fewer voices of one sound close together (TEA.md, Sound). ``
  and for `cap: "all"`:
  `` sound "knock-12" (starts frame 100) dropped: 16 voices already start within 15 frames of it. ``
  The message names the start frame, not the frame that declared it, because
  a voice declared ahead counts against voices on both sides
  (`voice.ts:304`). Later drops keep the `log` line; `finish` adds
  `` N voices dropped by the voice budget `` when N > 1.
- Browser: `RuntimeDeps.costWarnings?: boolean`, passed from `start.ts:150`
  (`costWarnings: opts.costWarnings === true`). In `#collectSound`, when
  `costWarnings` is on, log the first drop of the session through `#recordLog`
  with `level: "warn"`; `restart` clears the flag.

**How legitimate busy sound avoids it.** A sketch with many collisions decides
which ones to sound (one knock per 4 frames, the loudest one), as TEA.md asks.
The budget is a safety net; a sketch that leans on it warns once a run.

**Vocabulary lock-ins.** `RuntimeDeps.costWarnings`; `dropped[].cap`.

**Depends on.**
- `Score.add` returns `dropped` (`voice.ts:280`) and is the only budget site:
  searched `src/` for `MAX_SAME_SOUND`: `voice.ts:245`, `:268`, `:306`, and the
  runner's message (`runner.ts:224`).
- The engine is built in one place: searched `src/` for `new Runtime(`:
  `start.ts:150`.
- No example drops a voice today: UNVERIFIED. The run scripts grepped each
  transcript for `sound dropped` and printed no such line
  (`scratch/dev-diagnostics/run-six.sh`, `run-all.sh`), but the saved outputs
  do not show the grep separately from the warning grep. `examples:check`
  after this track settles it: a drop then fails the example.

**First implementation chunk.** The `cap` field, the headless warning, and
tests: in `test/core/sound/voice.test.ts`, a fifth voice of one sample gives
`cap: "same"`, a seventeenth distinct voice gives `cap: "all"`, and a voice
declared at a future frame between spaced voices is dropped with its own start
frame; in `test/headless/tea-runtime.sound.gpu.test.ts`, two drops give one
`warn` line and one `log` line, and the end count.

### Track 5: `switch-exhaustiveness-check` in `configs.recommended`

**What.** Move the rule, with its options and `parserOptions.projectService`,
from `canvas-loop/eslint.config.ts:24-40` into `recommended`
(`plugin.ts:220-231`). Delete `teaExhaustiveness` from the package's config.

**Why.** The plugin's documented config should carry the whole discipline.
Today a consumer must copy a second block from the package's own config.

**Direction.**
```ts
const recommended = {
  files: ["**/*-tea.ts"],
  plugins: { tea: plugin },
  languageOptions: { parserOptions: { projectService: true } },
  rules: {
    ...,
    "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true, allowDefaultCaseForExhaustiveSwitch: true }],
  },
} satisfies Linter.Config;
```
The block relies on the consumer's `@typescript-eslint` parser and plugin, as
the block it replaces does. This is a change to the public config: a consumer
that spreads `recommended` without a type-aware typescript-eslint setup gets
a config error, and a sketch outside its tsconfig gets a parser error. The
only consumer today is this package (What already exists, Lint), so nothing
breaks now. The plugin header (`plugin.ts:16-21`) and TEA.md
(`:1105-1106`, "and type-aware `switch-exhaustiveness-check`") say so: "needs a type-aware typescript-eslint setup; a sketch
must be in a tsconfig project".

**What it changes today.** Nothing in lint results for this repo. The preset
covers `src/**` already, and the moved block covers `test/gpu/*/*-tea.ts`
through `**/*-tea.ts`. All 67 `*-tea.ts` files (`git ls-files '*-tea.ts'`:
`src/examples` 17, `src/site` 10, `test/gpu/*` 40) are inside the tsconfig
`include` (`canvas-loop/tsconfig.json`, `"include": ["eslint.config.ts", "src/**/*", "test/**/*"]`;
its `exclude` names none of those directories). Its value is a complete
config for later consumers.

**Vocabulary lock-ins.** None.

**Depends on.**
- Only one consumer of `configs.recommended` (What already exists, Lint).
- The existing block works without registering the plugin itself
  (`eslint.config.ts:27-39` has no `plugins` key), so the moved block works in
  this repo the same way. Verified when `pnpm --dir canvas-loop lint` passes
  after the move.

**First implementation chunk.** The move, the header and TEA.md lines, and a
test in `test/eslint/plugin.test.ts` that lints a fixture sketch through
ESLint's `ESLint` class with the package's own config: an `update` whose
`switch (msg.type)` has `default: return model` and omits `keyup` reports
`switch-exhaustiveness-check`. The fixture lives under `test/eslint/fixtures/`
(inside the tsconfig `include`). Then `pnpm --dir canvas-loop lint`.

### Track 6: fix the gallery examples that strict runs fail

**What.** Fix the six idle examples, and any example that `RUN_LIMITS` makes
warn at its scripted length (expected: sound, for static parts). Keep each
scripted frame as it is, except where the fix moves a start by one frame.

**Why.** Under `RUN_LIMITS`, `examples:check` fails images (idle run 19),
sound (idle run 34; static 141 for 63 redraws) and lamps (idle run 11) at their
scripted lengths (`calibrate.out`). The other three warn only on longer runs,
but they teach the pattern the warning names, and the playground runs them
without end.

**Direction, per example.**
- `bounce` (`bounce-tea.ts:49`): the changing field is `ball.vy`. Return
  `model` from `tick` when the ball rests: on the floor, `|vy|` under the
  bounce cut-off, and no horizontal speed left. A test throw that lands
  shallow and still rolls must keep moving.
- `images` (`images-tea.ts:34` `return { ...model, t: msg.t };`): keep
  `spunAt`, and drop `t` from the model. A click sets `spin: "pending"`; the
  next `tick` stamps `msg.t`. `tick` returns `model` when no spin runs. The
  spin then starts one frame later than today (it used the last tick's `t`).
  Accepted; `cli diff` on the snapshot frames shows the change.
- `lamps` (`lamps-tea.ts:29` `return { ...model, frame: msg.frame };`): a
  click marks the lamp pending; the next `tick` stamps `msg.frame`. Today's
  comment (`:34-35`) says the lamp starts on frame N; with the stamp in tick N,
  it still does. `tick` returns `model` when no lamp is lighting.
- `scale` (`scale-tea.ts:51`): snap `tilt` to its target when within a
  bound, then return `model`. Pick the bound by pixels: 1e-3 rad moves the arm
  end by about 0.08 px at the frame-89 snapshot (reviewer's figure). Check the
  snapshot with `cli diff`; use 1e-4 if 1e-3 changes pixels.
- `shader` (`shader-tea.ts:19`): return `model` when `dusk` is unchanged.
- `sound` (`sound-tea.ts:56-62` sets `frame` each tick): `tick` keeps the
  frame while a ball falls or a bar rings. A bar rings for 10 frames after its
  hit (`drawBar`, `:105` `model.frame - h.at < 10`), so `tick` must keep
  stamping `frame` until the last ring ends, or the bar stays gold. After
  that, `tick` returns `model`. Bar clicks are stamped in `tick` as for lamps.
  The static weight is mostly the instruction text and floor (`draw`,
  `:110-116`); those go in a `v.picture`. The bars change fill, so they stay
  out of it.
- TEA.md `:906-907` teaches the pattern the fix removes: "a sound from a click
  on frame N starts at `model.frame + 1` when the model keeps the last tick's
  frame". Rewrite it to the stamp-in-tick pattern.

**Depends on.**
- The idle and static figures per example: `calibrate.out` and
  `run-six.out`. The probe's static figure is an upper bound; the real figure
  comes from `examples:check` after Track 1.
- Events at frame N run before frame N's tick: `runner.ts:186-188`
  (`for (const event of events) this.#dispatchEvent(event);` then the tick).
  So a flag set by a click at frame N is stamped by tick N.

**Checks.** `examples:check` stops at the last snapshot (`examples-check.ts:60-67`)
and compares two runs of the same code, so it cannot see a regression in the
idle tail or a change from the old version. Two additions:
- `examples:check` runs each example for 30 frames past its last snapshot
  (a tail at least 3 times `RUN_LIMITS.idleRedraws`). The tail frames are not
  captured unless they log, so output size barely changes.
- Before and after each fix, `cli diff` of every scripted snapshot. Accepted
  differences: images' one-frame spin start. Anything else is a bug in the fix.
- Unit-style run tests for two behaviours the snapshots do not pin: a sound
  bar clicked with no balls falling turns from gold to played after 10 frames,
  and its voice starts on the click's frame.

**First implementation chunk.** `shader` and `scale`, then `examples:check`
with Track 1 in place and the tail added, and `cli diff` of each scripted
snapshot before and after.

## Could this be simpler?

- **Simplest version.** Lower the two constants everywhere and fix the
  examples. It fails on development pages, which run without end and would
  warn in ordinary long sessions, against the boxholder's scope ("when doing
  dev runs", which this plan reads as stricter in the short scripted runs).
  And it leaves the warning where the build logs show agents skip it: in the
  transcript only. This plan adds the closing summary and the field names.
- **No summary, only lower limits.** The summary costs about 60 lines. It is
  what reaches a run shorter than 10 idle redraws, and it is where the field
  names appear for every run. The brief asks for it at any run length. Kept.
- **`repeat` field.** Cut: the browser already drops repeats (Track 3).
- **Lint move.** It changes no lint result today. It is about 60 lines with
  its test. Kept because the boxholder accepted it; it could be dropped with
  no loss to current sketches.
- **Per-sketch suppression.** Not built: a switch would teach agents to
  silence the warning instead of fixing the model.

## Subplans

None. No sub-question needs its own design step.

## Failure modes

> **Critical gap:** none. Each row below either has a test or fails loudly.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A GPU run test's sketch now has 10+ idle redraws, so a test that asserts an exact warning list (`tea-runtime.cost-warning.gpu.test.ts:33`, `:44`) fails | the suite itself | fix the test sketch to return `model`, or filter by message | clear (test fails) |
| A Bee Box figure that ticks idle now shows a warning in its `bbx figure run` transcript | — | intended; exit code of `bbx figure run` unchanged | clear in transcript |
| An agent skips an advisory warning because the exit code is 0 | Track 1 test (closing summary printed) | the closing line repeats the count after the transcript path; the next run warns again; `examples:check` fails the gallery | clear in output |
| A large model (thousands of particles) makes the diff slow on every idle redraw | Track 2 unit test (visit cap) | 10,000-value cap; diff only on idle redraws | — |
| A model holding a `Map` or typed array | Track 2 unit test | non-plain values are leaves compared with `sameData` | — |
| The diff names a field that changes and is used by `draw` below `STILL_EPSILON` | — | accepted: the field does change, and snapping it is the fix | clear |
| Many collisions drop dozens of voices | Track 4 test | one warning per sound per run | clear |
| `RUN_LIMITS` makes an example fail that the probe missed | `examples:check` | fix in Track 6 | clear (check fails) |
| Stamp-in-tick fix shifts a sound or lamp start by a frame | `examples:check` determinism; `cli diff` | review each diff | clear |
| A run that throws gets no summary | — | accepted: the error line ends the transcript | silent, accepted |
| A model holds a `Map`, typed array or class instance that changes | Track 2 unit test | compared by identity and named by path | clear |
| A cyclic or very deep model | Track 2 unit test (cap) | depth 3 and a 10,000-value cap; "not compared" result | clear |
| A step sequencer with a still drawing | Track 1 unit test (`sounded`) | redraws that added a voice do not count | — |
| A fix leaves an idle tail after the last snapshot | tail frames in `examples:check` | Track 6 | clear (check fails) |
| The sound fix stops ticking while a bar still rings | Track 6 run test | `tick` keeps the frame while a bar rings | clear (test fails) |
| A voice declared ahead is dropped with spaced neighbours, and the message gives wrong advice | `voice.test.ts` future-start case | message names the cap and the start frame | clear |
| A sketch's `console.error` would pass `cli run` but fail the gallery | Track 1 test | `errorLines` makes `cli run` exit 1 | clear |
| A consumer of `recommended` without type-aware setup | — | documented contract; one consumer today | clear (config error) |

## Agent-flow / user-flow edge cases

**Walk 1: an agent's idle sketch, way in.**
1. Agent runs `pnpm --dir canvas-loop run cli run sketch-tea.ts --events e.json`.
2. `main.ts:213` calls `teaRun`; `runner.ts:150-151` runs each frame.
3. `#runFrame` dispatches events, folds `tick` (`runner.ts:186-188`), draws
   (`:196`), and calls `sameDrawing` (`:200`).
4. The headless watch (`RUN_LIMITS`) counts 10 idle redraws and returns the
   warning, now with `` changing: `t` ``. `recordCostWarnings` writes a quiet
   `warn` line (`frame-recorder.ts:131-134`).
5. After the last frame, `finish()` (`runner.ts:157`) writes the summary `log`
   line.
6. `writeOutput` returns `warnLines`; `reportResult` prints them and the
   closing line, and leaves the exit code at 0.
7. The agent opens `out/transcript.md` and sees the warning at its frame and
   the summary at the end.

**Way out.** The agent makes `tick` return `model` when `t` is not needed.
The next run has no idle redraws, no summary line, no `warn` line and no
closing warning count.
Nothing is stored between runs: the watch lives in one surface for one run
(`headless/scene/surface.ts:112`).

**Walk 2: the playground.** A person opens the playground; `playground.ts:149`
sets `costWarnings: true`; the browser watch uses `PAGE_LIMITS`; an idle
example logs one console warning after 60 idle redraws, with the field names.
Switching sketch tears the session down (`playground.ts:131`) and the next
attach builds a new surface and watch. After Track 6 no gallery example warns.

**Walk 3: a held key.** A person holds Space on a figure. The first
`keydown` reaches `update`; the OS repeats are dropped at `canvas-dom.ts:57`;
`keyup` arrives on release. The sketch acts once with no latch.

- Wrong tag / wrong field: the diff names the field; the agent may snap the
  wrong one. ADDRESSED: the warning comes back on the next run until the
  right field stops changing.
- Stale ref: not applicable; nothing references stored data across runs.
- Two agents touching the same card: not applicable; no cards.
- Hand-edit drift: an events file with a held key has no way to send repeats
  (`tea-events.ts:9`); ADDRESSED, consistent with the browser.
- Fabricated free-form value: not applicable; no free-form input.
- Validation error UX: ADDRESSED by the message texts in Tracks 1, 2 and 4;
  each names the frame, the field or sound, and the fix.
- Partial migration / transition state: during rollout, Track 1 without
  Track 6 fails `examples:check`. ADDRESSED by landing them in one branch;
  `examples:check` gates the merge.
- Stored state that never clears: `#saidIdle`, `#saidStatic`
  (`same-drawing.ts:197-198`) and the new per-sound warned set and field
  counts. Each clears when a run starts again: the watch resets on a frame
  number that goes back (`same-drawing.ts:205-209`); the headless set lives in
  one `TeaRunner`; the browser set is cleared in `restart` beside `this.#score.clear();`
  (`engine.ts:179-192`, "Reseed and re-run from frame 0"). None must persist.

## NOT in scope

- `globalThis` writes in `draw`: our measuring harness caused them (brief).
- `cli run` running the lint: it would reach sketches outside the package,
  which no lint reaches today. Considered; a separate change with its own cost
  (eslint start-up per run).
- Making `bbx figure run` exit nonzero on warnings: a Bee Box command with its
  own callers; strict limits reach its transcripts already.
- A `u.frame` on `Util` so input handlers can stamp time without a pending
  flag: considered; the stamp-in-tick pattern works with no new API.
- Other inventory candidates (picture grown in many steps, many tiny
  same-style shapes, hit target size, hand-rolled helpers): not in this brief.
- Render-bundle replay (the remaining item of the idle-redraw issue).
- Rewriting TEA.md sections beyond the lines named here: the doc-staging work
  owns that. If it has moved a section, apply the same edit at the new place.

## Open design questions

- Should `bbx figure run` also fail on warnings? Lean no for now: box agents
  read its JSON `errors`, and a stricter gate there needs its own look at
  box figures in use.
- Should page limits move toward run limits later? Lean no until development
  pages show the same mistakes slipping through.
Neither is inside a first chunk.

## Knowledge audits

No box-agent concept changes: Bee Box agents do not write canvas-loop
sketches through box guidance that names these rules. The agent-facing change
is in canvas-loop's own docs and run output, which the canvas-brushes
head-to-head measures. No `knowledge-audits.yaml` entry.

## What will hold this after it ships

- Unit tests in `test/scene/same-drawing.test.ts` (no GPU): the limits, the
  field diff, the summary text. The decisions are pure functions of a scene
  sequence, which this file already drives (`run` helper, `:10-27`).
- A run test for the voice drop (`tea-runtime.sound.gpu.test.ts`).
- A browser test for the repeat drop (fake DOM, as `test/browser/mount.test.ts`
  does with `runtime.key`).
- `test/eslint/plugin.test.ts` for the recommended rule.
- `examples:check` holds every example clean under `RUN_LIMITS`.
- A test for `cli run`'s output and exit code: `reportResult` is in `main.ts`,
  which runs `main()` at import (`:226-231`). Move `reportResult` into a small
  exported function the test can call with a `RunResult`; no process spawn. It
  checks that warn lines alone print a closing count and leave the exit code
  at 0, and that an error line sets exit 1. No new test tier.

## Implementation order

1. Track 5 (lint): independent, smallest.
2. Track 3 (`keydown` docs and test): independent.
3. Track 1 chunk: limits and constructor; run the suite; fix test sketches
   that now warn.
4. Track 2: field diff and summary.
5. Track 6: the examples, until `examples:check` passes under `RUN_LIMITS`.
6. Track 1 rest: `warnLines`, `errorLines`, closing summary, exit code, docs.
7. Track 4: voice drop warning, headless then browser.

No new module: every change is in an existing file, so `pnpm layout-check`
has no new unit to place. Each commit that touches docs runs `pnpm doc-check`
from `beebox/`.

## Rollout shape

Cross-model plan review, round 1: codex gpt-6.2-sol
(`scratch/cross-model/canvas-loop-dev-diagnostics.answer.md`). Accepted and
folded in: the model diff's handling of `Map`s, depth and getters; counting
after warnings and no click hint on params-only runs; the probe figures as
leads only; one drop warning per run naming the cap and start frame;
`console.error` counted with warnings; the sound example's ringing bars; the
bounce rest test; the scale snap checked by pixels; an idle tail in
`examples:check`; a lint fixture test and the public config note; headless
events rejecting a held-key repeat. The reviewer proposed advisory idle and
static warnings; the boxholder agreed. The sequencer case is also handled with
`sounded`, so a sketch that sounds on each step does not warn at all.
Boxholder decisions, 2026-11-22: warnings are advisory (exit 0, closing
summary); no `keydown.repeat` field.

Tests first, per track, as named above; done when they pass, the canvas-loop
suite passes, `pnpm --dir canvas-loop run examples:check` passes, and
`pnpm --dir canvas-loop lint` passes. No data changes shape. No migration.
The change lands as one branch; the stricter limits reach agents on merge.

## Implementation notes

Implemented on the `canvas-brushes` branch, 2026-11-22. Where it departs from
the tracks above:

- **New modules.** The plan said none; file-size and layout limits needed
  five. The watch moved to `canvas-loop/src/scene/same-drawing/watch.ts`, with
  the field diff beside it in `model-diff.ts` (layout rule 5). `runner.ts` and
  `browser/runtime/engine.ts` were at the 300-line limit, so a run's sound
  lines went to `headless/tea-runtime/sound-lines.ts` and a page's voices to
  `browser/runtime/voices.ts`. The `cli run` report is `headless/cli/report.ts`.
- **Track 3.** The events parser does not reject a second `keydown` before its
  `keyup`. Review round 1 showed real browser recordings hold one (both Shift
  keys, a `keyup` lost to a focus change). The doc comment, TEA.md sentence and
  browser test landed. The orbit example's events file pressed ArrowUp twice
  with no `keyup`; it now presses once.
- **Track 1.** A redraw that started a sound is not idle and also ends a run of
  idle redraws (review round 1), so a sequencer that sounds on alternate
  frames never warns. A checkpoint lists error lines with the run's errors.
- **Track 6.** `examples:check` with `RUN_LIMITS` and the 30-frame tail also
  failed `night-room` (static parts) and `scale` (static caption). Night-room
  keeps its room in one picture inside the lit group; scale snaps at 1e-4
  (1e-3 changed 1,112 pixels at frame 89) and keeps its caption in a picture.
  Sound takes the frame only when the drawing changes (on a hit, while a ball
  falls, and when a bar stops ringing). Every scripted snapshot is
  pixel-identical before and after (`cli diff`) except images' frame 32 (the
  spin starts one frame later); sound's voice lines and `sound.wav` are
  unchanged.
- **Track 4.** The first-drop warning also names the voice's detail
  (`sound "knock-4" knock (starts frame 5) dropped: …`) and advises fewer
  voices for both caps.
- Cross-model review: codex gpt-6.2-sol, two rounds
  (`scratch/cross-model/dev-diagnostics.answer.md`, `.r2.answer.md`). Rejected:
  a module-scope `console.error` at import leaves exit 0; the console is
  captured only during the run, unchanged by this plan.
