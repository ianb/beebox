---
title: "canvas-loop head-to-head: agents build the same pieces in canvas-loop, D3, p5.js and PixiJS"
status: implemented
workstream: canvas-brushes
issues:
  - ../../../issues/closed/exploration/2026-11-22-canvas-loop-head-to-head-with-animation-libraries.md
---
# canvas-loop head-to-head

Agents build the same small interactive pieces in canvas-loop and in three other libraries, and we compare how efficiently the agents worked, how complete and good the results are, and how fast they run. The aim is to learn where canvas-loop helps or gets in an agent's way, not to crown a winner.

The boxholder, 2026-11-22 (discussion in chat): libraries PixiJS, p5.js and D3 ("D3 ... for some of the educational examples", "more interested in D3 for physics toy or something"); not Motion; a range of pieces drawn from what canvas-loop is used for; "Inputs and HTML/text is a hard one, so we should include that"; painterly for the canvas systems; "we should pressure them to implement efficiently", meaning the agents should work efficiently ("try to get 'er done"); "You should be able to do this in subagents entirely".

**Issues addressed:** `issues/closed/exploration/2026-11-22-canvas-loop-head-to-head-with-animation-libraries.md`.

## Design

No design section: a research experiment; nothing a person meets in the box changes.

## Smallest fix and budget

**Pilot (this plan):** five pieces, 18 builds, one run each, then measurement and judging, run in two tranches (see Review decisions).

| Piece | Systems | Builds |
|---|---|---|
| 1 Explainer: Fourier epicycles drawing a shape; a slider for the number of terms; the series plotted beside it | canvas-loop, D3, p5, PixiJS | 4 |
| 3 Physics toy with sound: stack falling blocks (frozen spec below), score, a sound on landing | canvas-loop, D3, p5, PixiJS | 4 |
| 5 Character: a creature walking over uneven ground, stepping onto and over things, reacting to clicks | canvas-loop, p5, PixiJS | 3 |
| 6 Painterly scene: a small landscape in a watercolor look; dusk falls over time and lights come on | canvas-loop, p5, PixiJS | 3 |
| 7 Text and inputs: a worksheet with a wrapped explanation (emphasis), a number field the learner types into, a diagram that updates, check and hint buttons, feedback text | canvas-loop, D3, p5, PixiJS | 4 |

**Cost:** about 110–190 k tokens per build (the 2026-11-21 demo agents), so about 2.5–3.5 M tokens for the builds, plus the harness, measurement and judging agents. Wall time a few hours with builds in parallel batches.

**Later (not this plan):** piece 2 (an animated chart: sample means falling into a histogram) and piece 4 (generative growth), and repeat runs for variance.

## Stated preferences this plan trades against

- **Boxholder (above):** agent efficiency is a scored outcome; the brief says so ("read what you need, then get it built; stop when the checklist is met") without forbidding exploration.
- **Fairness:** every build agent gets the same model, the same piece brief, the same harness for viewing and measuring in Chrome, and web access to its library's docs. canvas-loop agents also have canvas-loop's own docs and headless renderer: that is part of what canvas-loop is, and part of what is measured.
- **Public repo hygiene:** third-party library code and build outputs stay out of the repo. Work lives in `~/src/workstream-exhibits/canvas-brushes/head-to-head/` (outside the repo); only the plan and the final report are committed.

## What already exists

- `bin/browse` (`.claude/skills/browse/SKILL.md`): Chrome driving with `eval`, `trace start|stop`, `record start|stop` (video), `set viewport`. **Reuse** for viewing, scripted interaction, frame timing and recording.
- canvas-loop's `cli page` builds a live page served at `http://localhost:3210/canvas-brushes/dev/canvas-loop-pages/<name>.html`; `cli run --timing --ratio 2` and the cost warnings. **Reuse** for the canvas-loop builds.
- The 2026-11-21 demo round (`scratch/demo-briefs/common.md`) is the model for a brief and report; its art-quality guidance ("make it genuinely good to look at") carries over.
- Subagent results report tokens, tool uses and duration. **Reuse** as the process metrics.

## Prior art (external)

None needed for the method; the libraries' own docs are the agents' references (p5.js, PixiJS v8, D3 v7).

## Ontology

- **Piece:** one of the five briefs, each with a numbered checklist.
- **Build:** one agent's attempt at one piece in one system, in `head-to-head/<piece>/<system>/`, ending with a page that loads in Chrome and a short report.
- **Interaction script:** per piece, one fixed sequence of pointer and key events with timings, played by the harness against every build of that piece (each build exposes the same named targets: the brief fixes their screen positions).
- **Process metrics:** tokens, tool uses, wall time (from the subagent result) and check-and-fix rounds (from the agent's report).
- **Result metrics:** checklist completeness (judge), frame time p50/p95/max at device ratio 2 under the interaction script (harness), code size, and blind quality ranking (judge, and the boxholder if wanted).

## Review decisions (codex gpt-6-sol, 2026-11-22)

- **Native workflows, one common acceptance.** Each system's agent works the way that system is normally used (canvas-loop with its headless renderer, transcripts and cost warnings; the others in the browser with their docs and examples); every build then passes the same browser acceptance check. The report separates setup, iteration and browser verification time. A claim about what the headless renderer itself saves would need a separate canvas-loop browser-only run; not in the pilot.
- **Worksheet (piece 7) uses HTML as people do.** Every system may use HTML/CSS for prose and controls, with SVG or canvas for the diagram; the layout is free within one 900×600 viewport. The harness finds HTML controls by accessible role and name, and drawn objects through a small adapter each build exposes (`window.__targets()` returning named target positions). Acceptance: tab through the controls, edit the value, check a wrong then a right answer, request a hint, and wrap at a narrower width (600 px).
- **Frozen specs.** Physics toy: stacking. Blocks fall from a dropper the player moves with the pointer or arrow keys and releases with a click or space; a block that lands on the stack stays; one that falls off ends the round; the score is the stack height; a sound plays on each landing after the first user gesture. Animated pieces list the beats a judge must see; layout, technique and art direction stay open. Dependencies: the system's library only (pinned), no other packages and no external assets.
- **Timing.** `requestAnimationFrame` intervals plus a check that frames visibly change (a hash of a downscaled canvas or SVG snapshot every frame in a sampling window); calibrated first on a known-smooth and a deliberately janky page. Chrome is pinned and run in the foreground, with the GPU backend and the canvas backing sizes logged at ratio 2; fixed warm-up and sampling windows; all three runs kept; video recorded in a separate pass. For the worksheet, input-to-visible-update latency.
- **GPU and browser isolation.** Live-browser GPU work and headless renders share the `bin/with-gpu` lock, and time spent waiting for it is recorded separately. Each build agent uses its own browse session, and isolation is proven with overlapping agents during the harness preflight. Final timing runs in a quiet window.
- **Blind judging.** The judge scores visual quality from anonymized clips and stills in random order, with equivalent states, durations and audio, against anchored criteria (finish, motion, clarity), with ties allowed, and records its guess of each system. Checklist verification and code reading come after the quality scores are recorded.
- **Variance.** Common resource cap (80 turns) and a short quality rubric in the brief so "get it done" leaves room for finish. One matched pair is repeated with fresh agents before generalizing. Incomplete builds stay in the results.
- **First tranche.** Worksheet in all four systems plus the physics toy in canvas-loop and D3 (6 builds), plus one repeated pair (2 builds): 8 builds. The remaining cells (pieces 1, 5, 6 and the other physics builds) run only after this tranche shows both sides can be measured. Raw measurements and recordings live in `~/src/workstream-exhibits/canvas-brushes/head-to-head/`; the committed report links to them and includes the key stills.

## Tracks / scope

### Track 1: harness (one agent, first)
- A static server for `head-to-head/` on a fixed local port, and a page template per system (p5, PixiJS, D3 from pinned npm versions installed under `head-to-head/node_modules`, bundled with esbuild into each build's `index.html`).
- `measure <url> <interaction.json>`: opens the page at a 2× viewport through `bin/browse`, injects a `requestAnimationFrame` frame-interval recorder, plays the interaction script with real input events, records video (`record start/stop`), and writes frame-time p50/p95/max and dropped frames to JSON.
- The five interaction scripts and the five briefs (each: what to build, the checklist, fixed target positions for scripted input, 900×600 CSS px, the efficiency instruction, the turn backstop of 80).
- Proof: a trivial page per system and a canvas-loop example measured end to end.

### Track 2: builds (18 agents, parallel batches of about 6)
- Each agent gets the common brief, its piece brief and its system; builds; checks with the harness; stops at the checklist; reports what it did, check rounds, and what it had to write by hand.

### Track 3: measurement and judging
- One agent runs `measure` on all 18 builds, with the same machine and no other GPU work, three times each, keeping the median.
- Judging by the other model family (codex), blind: builds renamed A–D per piece, recordings and pages given without system names (D3 pieces may still be recognizable as SVG; noted). Scores the checklist per build and ranks quality per piece with reasons; a second pass reads the code for efficiency of the implementation and hand-written machinery.
- The boxholder may rank the recordings blind too.

### Track 4: report
- `research/canvas-loop-head-to-head/README.md`: the tables (process, completeness, frame time, quality), one recording frame per build, what each library made easy or hard, and canvas-loop gaps found, each filed as an issue or added to an existing one.

## Could this be simpler?

One piece in two systems would show anecdotes, not a range. The five-piece pilot is the smallest that covers explainers, physics, characters, painterly work and text input, which are what canvas-loop is used for. Repeat runs and two more pieces are deferred until the method proves out.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A build never finishes or blows its budget | — | Turn backstop; reported as incomplete with what exists | Clear |
| The interaction script misses a build's targets | Planned (harness check per build) | Fixed target positions in the brief | Clear in the recording |
| Frame timing differs by run or by other GPU load | Planned (3 runs, median; one at a time) | — | Visible spread |
| The judge recognizes systems | — | Renamed builds; noted in the report | Noted |
| Third-party code lands in the repo | — | Work outside the repo | — |

## NOT in scope

- Pieces 2 and 4, repeat runs, and box-figure versions of the pieces.
- Motion, anime.js, Three.js, Remotion, Revideo.
- Changing canvas-loop during the experiment (gaps are recorded and filed, not fixed mid-run).
