# Acknowledgements

Bee Box uses ideas from other projects, people, and publications. This file names them.

An entry appears here when we adopted an idea, changed it to fit, or used it as a direct model, and the result is in this repository today. Ideas that we only evaluated do not appear. Each entry names the source, what we took, and where it landed.

Licensed assets that we redistribute are listed at the end. The research notes under [`research/`](research/) record the projects we evaluated, including the ones we took nothing from.

Add an entry in the same commit that lands the idea. Name the source as its project presents it, link it, state its license, say what we took in one line, and name the file it landed in.

## Ideas we adopted

### agent-browser, by Vercel Labs

- **Source:** [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser) (Apache-2.0).
- **What we took:** The browser automation CLI and its dashboard as the box browser that the box agent and the person share; beebox runs it unmodified and proxies the dashboard.
- **Where it landed:** `beebox/package.json` (pinned dependency); the box browser per `beebox/docs/plans/shared-browser.md`.

### openWakeWord, by dscripka

- **Source:** [dscripka/openWakeWord](https://github.com/dscripka/openWakeWord) (Apache-2.0 code).
- **What we took:** The streaming steps that turn microphone audio into a wake phrase score: mel frames, speech embeddings, then a small model per phrase, with its window sizes and scaling. Rewritten in TypeScript for the browser.
- **Where it landed:** `beebox/src/frontend/src/lib/audio/wake-word/engine/detector.ts`

### marked, by the marked.js project

- **Source:** [markedjs/marked](https://github.com/markedjs/marked) (MIT).
- **What we took:** Its lexer reads a dapple popup's Markdown (CommonMark with GFM tables, strikethrough and task lists) into tokens; dapple builds the DOM and the headless readout from them itself, without marked's renderer.
- **Where it landed:** `dapple/package.json` (pinned dependency); `dapple/src/scene/html/markdown.ts`.

### Automatic curve fitting, by Philip J. Schneider

- **Source:** "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems, 1990 (published algorithm)
- **What we took:** Fitting dense points with cubic Béziers by least squares, Newton reparameterization, and splitting where the error is worst; dapple splits at real corners first.
- **Where it landed:** `dapple/src/core/fit-curve.ts`

### Karplus–Strong string synthesis, by Kevin Karplus and Alex Strong

- **Source:** "Digital Synthesis of Plucked-String and Drum Timbres", Computer Music Journal 7(2), 1983 (published algorithm)
- **What we took:** The plucked-string algorithm: a noise burst circulating through a delay line one period long, averaged on each pass.
- **Where it landed:** `dapple/src/core/sound/synth.ts`

### Modal synthesis and two-operator FM

- **Source:** modal synthesis of struck bars and bells as sums of decaying partials (Perry Cook, *Real Sound Synthesis for Interactive Applications*, 2002); FM synthesis (John Chowning, "The Synthesis of Complex Audio Spectra by Means of Frequency Modulation", 1973), as in the DX7 electric piano.
- **What we took:** marimba, bell and kalimba as decaying sine partials at measured ratios; the electric piano as one carrier with a decaying modulation index.
- **Where it landed:** `dapple/src/core/sound/instruments.ts`

### IMPaSTo, by William Baxter, Jeremy Wendt and Ming C. Lin

- **Source:** "IMPaSTo: A Realistic, Interactive Model for Paint", NPAR 2004 ([paper](https://gamma.cs.unc.edu/IMPASTO/publications/Baxter-IMPaSTo_Print-NPAR04.pdf)).
- **What we took:** Its idea that a brush pressed into paint pushes it out into ridges along the stroke's edges, as a closed-form height profile with a raised bead on each side instead of a simulation.
- **Where it landed:** `dapple/src/gpu/shader-paint.ts`

### aibrush, by neokrasav4ik

- **Source:** [neokrasav4ik/aibrush](https://github.com/neokrasav4ik/aibrush) (AGPL-3.0; ideas only, no code copied).
- **What we took:** Bristles grouped into strands that share their paint and their lift-off, paint that runs out as breaks instead of a fade, and a fixed light from the upper left on the paint's relief. Its dotting measure (marks shorter than 1.5 of their width, flagged from 30%), stated as a fact without a verdict.
- **Where it landed:** `dapple/src/gpu/shader-bristle.ts`, `dapple/src/gpu/shader-paint.ts`, `dapple/src/headless/scene/dotting.ts`

### d3-zoom, by Mike Bostock

- **Source:** [d3/d3-zoom](https://github.com/d3/d3-zoom) (ISC), its `defaultWheelDelta`.
- **What we took:** A trackpad pinch read as a Ctrl-wheel with a log2 zoom per wheel delta, and a line-mode delta as a fixed number of pixels; adapted to a pinch scale of `2 ** (-dy * 0.02)` for `dy` in CSS pixels and a 25-pixel line.
- **Where it landed:** `dapple/src/browser/keys/wheel.ts`

### perfect-freehand, by Steve Ruiz

- **Source:** [steveruizok/perfect-freehand](https://github.com/steveruizok/perfect-freehand) (MIT).
- **What we took:** Its stroke radius for a pressure, `size × (0.5 − thinning × (0.5 − pressure))`, as the radius of dapple's ink. The ink is now a union of capsules drawn on the GPU, so the package is no longer a dependency.
- **Where it landed:** `dapple/src/gpu/shader-brush.ts` (the `capsules` entry).

### restic, by the restic contributors

- **Source:** [restic](https://github.com/restic/restic) (BSD 2-Clause; [license](beebox/deploy/restic-LICENSE)).
- **What we took:** Its encrypted, deduplicated repository and snapshot, check, retention, and restore commands as the backup format and engine.
- **Where it landed:** `beebox/src/core/box-backup/`, `beebox/deploy/install-restic.sh`, and `beebox/docs/backups.md`.

### Just Press Record

- **Source:** [Open Planet Software's recording integrations](https://openplanet.zendesk.com/hc/en-gb/articles/48116180645521-One-tap-recording-integrations) (proprietary product; no source code or assets copied).
- **What we took:** Distinct Start and Stop recording tasks across Siri, Shortcuts, and system controls, with audio preserved independently of transcription.
- **Where it landed:** `ios-app/BeeBox/Intents/VoiceNoteIntents.swift`, `Services/VoiceNoteCoordinator.swift`, and `ios-app/BeeBoxControls/BeeBoxControls.swift`.

### A (more) Modern CSS Reset, by Andy Bell

- **Source:** https://piccalil.li/blog/a-more-modern-css-reset/ (blog post; no license stated; we wrote our own rule from the idea)
- **What we took:** One global `prefers-reduced-motion` rule that sets animation and transition durations near zero on every element; we added a spinner exemption that slows it instead.
- **Where it landed:** `beebox/src/frontend/src/index.css`

### Agent Skills, by addyosmani (Addy Osmani)

- **Source:** https://github.com/addyosmani/agent-skills (MIT)
- **What we took:**
  - From `code-simplification`, `api-and-interface-design`, and `deprecation-and-migration`: behavior-preserving simplification, Hyrum's Law as a check on interface changes, and "code is a liability".
  - From `frontend-ui-engineering` and `performance-optimization`: frontend habits (primitives first, data kept apart from presentation, loading, empty, and error states, an accessibility baseline, no "AI aesthetic") and reserved image space against layout shift.
  - From `context-engineering`: principles that we folded into our own box-prompt skill. These are attention budget over window size, write it down, why and not just what, an example beats a description, pointers and not copies, and ingested text as data.
  - From `spec-driven-development`: the "Common rationalizations" table (excuse, then reality) and the "Red flags" list, to stop an agent from talking itself past a rule. Superpowers' Common-Mistakes and Red-Flags structure was a second example.
  - From `spec-driven-development`: state a plan's done-when as testable criteria, that is, the tests that must pass.
- **Where it landed:** `beebox/frontend.md`, `.claude/skills/bbx-context/SKILL.md`, `.claude/skills/bbx-migration/SKILL.md`, `.claude/skills/bbx-plan/TEMPLATE.md`

### Agent Skills for Intelligent Textbooks (ibook-skills), by Dan McCreary

- **Source:** https://github.com/dmccreary/ibook-skills (CC BY-NC-SA 4.0)
- **What we took:**
  - Concept-graph construction rules (entity names, one teachable unit per node, no orphans, no degenerate chains), an orphan-node lint, and agent self-review of the map.
  - Claim classification by source support (verified, directional, qualitative, unsupported). Missing data is stated, not filled in.
  - A render check as part of figure authoring, and worked figure examples that include a categorization-sort practice.
- **Where it landed:** `beebox/src/plugins/courseware/concept-map.ts`, `beebox/src/core/box/guidance-sync/skills/content.ts`, `beebox/src/core/box/guidance-sync/skills/core.ts`

### Backward design, spiral curriculum, Bloom's revised taxonomy, by Grant Wiggins and Jay McTighe; Jerome Bruner; Anderson and Krathwohl

- **Source:** https://www.ascd.org/books/understanding-by-design-expanded-2nd-edition (book); Bruner, *The Process of Education* (1960); Anderson and Krathwohl, *A Taxonomy for Learning, Teaching, and Assessing* (2001)
- **What we took:** A course's success criteria as the destination, set first. `complements` cycles for concepts that are learned together. An optional Bloom target level for each node.
- **Where it landed:** `beebox/src/plugins/courseware/course.ts`, `beebox/src/plugins/courseware/concept-map.ts`, `beebox/src/plugins/courseware/progress.ts`

### claude-elixir-phoenix, by Oliver Kriska (oliver-kriska)

- **Source:** https://github.com/oliver-kriska/claude-elixir-phoenix (MIT)
- **What we took:** The `requirements-verifier` check. Each plan requirement is classified MET, PARTIAL, UNMET, or UNCLEAR against `file:line` evidence, never from commit messages and never with an invented citation. We run it as a step in finish that reports and does not block.
- **Where it landed:** `.claude/agents/finish.md`

### The Elm Architecture, by Evan Czaplicki

- **Source:** https://guide.elm-lang.org/architecture/ (guide text CC BY-NC-ND 4.0; we use the pattern only)
- **What we took:** The init/update/view program shape. A sketch's model is a pure fold of message data. Types, a runtime deep-freeze, a replay diff, and lint enforce Elm's purity in TypeScript.
- **Where it landed:** `dapple/docs/start.md` and `dapple/docs/contract.md` (produced from `dapple/facts/`)

### Flutter golden tests, by The Flutter Authors

- **Source:** https://api.flutter.dev/flutter/flutter_test/matchesGoldenFile.html (repository https://github.com/flutter/flutter, BSD 3-Clause)
- **What we took:** The frame-stepped test shape. An injected event takes effect on the next stepped frame, and a snapshot is taken on demand.
- **Where it landed:** `dapple/src/headless/tea-runtime/runner.ts`, `dapple/README.md`

### Ghost-CLI, by TryGhost

- **Source:** https://github.com/TryGhost/Ghost-CLI (MIT)
- **What we took:** `ghost doctor` as a preflight gate that runs before upgrade. The Ghost-CLI rollback bug ([#699](https://github.com/TryGhost/Ghost-CLI/issues/699)) set our rule that code and data revert as one unit.
- **Where it landed:** `beebox/src/cli/commands/upgrade.ts`

### gstack, by Garry Tan (garrytan)

- **Source:** https://github.com/garrytan/gstack (MIT)
- **What we took:**
  - The shape of the `/codex` skill for cross-model review: a read-only reviewer from the other model family, review and challenge modes, and a filesystem-boundary prefix on the prompt.
  - Plan-review sections from `plan-eng-review`: stated preferences as the review spine, failure modes per codepath, user-flow edge cases, what already exists, and NOT in scope.
- **Where it landed:** `.claude/skills/cross-model/SKILL.md`, `bin/cross-model-run`, `.claude/skills/bbx-plan/SKILL.md`, `.claude/skills/bbx-plan/TEMPLATE.md`

### Imbue Studio, by Imbue

- **Source:** `.agents/shared/references/user-facing-language.md` in https://github.com/imbue-ai/default-workspace-template (no license stated for that file; we took its structure and wrote our own text)
- **What we took:** One reference for everything the person reads: who is reading, a table of "invisible plumbing" words with lay translations, bad/good pairs, and three triggers for switching to technical words.
- **Where it landed:** `beebox/docs/box/speaking-to-the-person.md`, the SPEAKING section of `beebox/src/core/agent-guide/guide.md`

### Jupyter, by Project Jupyter

- **Source:** https://jupyter-server.readthedocs.io/en/latest/operators/security.html (BSD 3-Clause)
- **What we took:** A one-time token, printed to the console at start, to claim a fresh server.
- **Where it landed:** `beebox/src/webapp/setup-token.ts`

### llms.txt, by Jeremy Howard (AnswerDotAI)

- **Source:** https://llmstxt.org/ (repository https://github.com/AnswerDotAI/llms-txt, Apache-2.0)
- **What we took:** An `llms.txt` index and a `.md` twin of each page, for agents that read the public site.
- **Where it landed:** `site/build.ts`

### mattpocock/skills, by mattpocock

- **Source:** https://github.com/mattpocock/skills (MIT)
- **What we took:**
  - From `diagnosing-bugs`: build a tight feedback loop first, as the core of debugging.
  - From `improve-codebase-architecture` and `codebase-design`: the deepening pass, the deletion test, and the module, interface, depth, and seam vocabulary.
- **Where it landed:** `beebox/docs/testing.md`, `beebox/code-style.md`

### Modern Web Guidance, by Google Chrome

- **Source:** [GoogleChrome/modern-web-guidance-src](https://github.com/GoogleChrome/modern-web-guidance-src) (Apache-2.0).
- **What we took:** The detection logic of its `ime-safe-enter-submit` static matcher, ported to an ESLint rule: an Enter test in a keydown handler needs an IME composition check, with its exemptions for button-like elements, modifier-gated Enter, and suppress-only branches.
- **Also took:** the `accessible-names` finding that `aria-label` on a role-less `div`/`span`/`p` is dropped, and the `responsive-design` finding that `100vh` overshoots on mobile Safari, as the rules `aria-label-needs-role` and `no-viewport-height-class`; the `dialog` guide's native-`<dialog>` rule as `prefer-native-dialog`; and the `typography` guide's rem font sizes as `no-px-font-size-class`.
- **Where it landed:** `personal-vibe-check/rules/ime-safe-enter.ts`, `aria-label-needs-role.ts`, `no-viewport-height-class.ts`, `prefer-native-dialog.ts`, `no-px-font-size-class.ts`; the same checks as `bbx view check` advice for box views in `beebox/src/core/views/advice/`.

### No Mistakes, by kunchenguid

- **Source:** https://github.com/kunchenguid/no-mistakes (MIT)
- **What we took:** Rules for the review prompt. The reviewer traces a concrete input, reconstructs the original failure behind a claimed fix, and scopes each finding by its smallest honest remedy.
- **Where it landed:** `.claude/skills/cross-model/SKILL.md`

### OpenClaw and Hermes Agent, by OpenClaw Foundation; Nous Research

- **Source:** https://github.com/openclaw/openclaw (MIT), https://github.com/NousResearch/hermes-agent (MIT)
- **What we took:** One `doctor` preflight command that gives a one-line fix for each failure and ends every install path, after `openclaw doctor` and `hermes doctor`.
- **Where it landed:** `bin/doctor.ts`

### OpenClaw, by OpenClaw Foundation

- **Source:** https://github.com/openclaw/openclaw (MIT)
- **What we took:**
  - Cheap security checks at commit time (private keys, merge-conflict markers, shellcheck), taken from OpenClaw's pre-commit configuration and run through husky.
  - From OpenClaw's commitments feature: todos that the agent owns, and a provenance field that marks agent-authored todos so that triage can weigh them differently.
- **Where it landed:** `bin/precommit-security.ts`, `.husky/pre-commit`, `beebox/src/shared/todo-model.ts`, `beebox/src/core/triage/todo.ts`

### OpenCode, by Anomaly (anomalyco)

- **Source:** https://github.com/anomalyco/opencode (MIT)
- **What we took:** One declared, static small-model slot for cheap passes, with no router and no fallback.
- **Where it landed:** `beebox/docs/model-policy.md`, `beebox/src/core/model-policy.ts`, `beebox/src/core/box/config.ts`

### pi, by Mario Zechner (earendil-works)

- **Source:** [pi](https://github.com/earendil-works/pi) (MIT, as declared in the package metadata).
- **What we took:** The pi coding-agent harness as a third box engine, used as a library.
- **Where it landed:** `beebox/src/core/agent/pi-run/`, `beebox/src/services/claude-chat/pi-chat.ts`, and `beebox/docs/pi-engine.md`.

### React's rules for children, by Meta

- **Source:** [React](https://react.dev/learn/conditional-rendering), "Conditional Rendering" (React is MIT; its documentation is CC BY 4.0).
- **What we took:** A list of children skips `null`, `undefined` and `false` and flattens nested lists. Unlike React, a number is refused, so `count && v.rect(…)` with `count` 0 is an error, not a drawn 0.
- **Where it landed:** `dapple/src/scene/recorder/children.ts`

### Sentry feedback widget, by getsentry (Sentry)

- **Source:** https://github.com/getsentry/sentry-javascript (MIT)
- **What we took:** A one-frame screenshot of the current tab through `getDisplayMedia` with `preferCurrentTab` and `selfBrowserSurface`. The stream closes at once.
- **Where it landed:** `beebox/src/frontend/src/components/chat/screenshot-capture.ts`

### Spidermon, by Scrapinghub (Zyte)

- **Source:** [scrapinghub/spidermon](https://github.com/scrapinghub/spidermon) (BSD-3-Clause).
- **What we took:** comparing a scrape's item count with earlier runs to catch a read that succeeded and is wrong. Here the check runs before the read is stored, for each part of a site, and holds that part back.
- **Where it landed:** `beebox/src/core/sources/apply/screen.ts`

### Superpowers, by obra (Jesse Vincent)

- **Source:** https://github.com/obra/superpowers (MIT)
- **What we took:**
  - From `systematic-debugging`: the Iron Law (no fix before the cause is pinned down) and a circuit-breaker that stops after three failed fixes.
  - From `writing-skills`: skill descriptions state triggering conditions only, so agents read the skill body instead of following a summary. This rule reached us through claude-elixir-phoenix's review of Superpowers.
- **Where it landed:** `beebox/docs/testing.md`, `.claude/skills/field-probe/SKILL.md`, `.claude/skills/*/SKILL.md` (frontmatter descriptions)

### TiddlyWiki, by TiddlyWiki (Jeremy Ruston, UnaMesa Association)

- **Source:** https://github.com/TiddlyWiki/TiddlyWiki5 (BSD 3-Clause)
- **What we took:** A collection is selection, iteration, and per-item rendering. It is not a stored object.
- **Where it landed:** `beebox/docs/implemented-plans/todo-collection.md`

### UI/UX Pro Max, by nextlevelbuilder

- **Source:** https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (MIT)
- **What we took:** From the `ui-ux-pro-max` checklist: motion used sparingly with `prefers-reduced-motion`, heading hierarchy, one primary action per area, and form validation on blur with focus on the first invalid field.
- **Where it landed:** `beebox/frontend.md`

### Vault audit devices, by HashiCorp

- **Source:** https://developer.hashicorp.com/vault/docs/audit (repository https://github.com/hashicorp/vault, Business Source License 1.1)
- **What we took:** The audit-device rule for the secret access log: never log a value, and HMAC a value if it must appear.
- **Where it landed:** `beebox/src/core/secrets/access-log.ts`

### "Why the world's best AI startups write bad prompts", by Wulfie Bain (@wulfie_bain_)

- **Source:** https://x.com/wulfie_bain_/status/2098060386813566990 (none stated)
- **What we took:** Structure instructions like code: MECE sections, one home per fact, and names as the search path. These became the organizing principles for our docs.
- **Where it landed:** `beebox/docs/README.md`

## Conventions we follow

Field conventions and published methods, not one project's idea. One line each, with a canonical reference.

- **Catch-up scheduling** (anacron): a job is due from its persisted last-run time, so a missed run happens on the next wake. [anacron(8)](https://man7.org/linux/man-pages/man8/anacron.8.html). Landed in `bin/lib/schedules-runner.ts`.
- **Capture inline, aggregate in a generated view** (Org-mode agenda): todos are written where they arise and collected by a view. [Org manual, Agenda Views](https://orgmode.org/manual/Agenda-Views.html). Landed in `beebox/src/core/todo/collect-types.ts`, `beebox/src/core/todo/collection.ts`.
- **One stable key per streaming message** (Vercel chatbot, assistant-ui, Streamdown): one component from first token to final, status as a prop. [vercel/chatbot](https://github.com/vercel/chatbot), [assistant-ui](https://github.com/assistant-ui/assistant-ui). Landed in `beebox/src/frontend/src/components/chat/AGENTS.md`.
- **MECE sibling sections** (Barbara Minto, *The Pyramid Principle*): sibling doc sections do not overlap and together cover the parent. [barbaraminto.com](https://www.barbaraminto.com/). Landed in `beebox/docs/README.md`.
- **Deep and shallow modules** (John Ousterhout, *A Philosophy of Software Design*), via mattpocock/skills. [Book page](https://web.stanford.edu/~ouster/cgi-bin/book.php). Landed in `beebox/code-style.md`.
- **Simplified Technical English, in spirit** (ASD-STE100): short active sentences, one idea per sentence, consistent terms. We do not claim conformance. [asd-ste100.org](https://www.asd-ste100.org/). Landed in `issues/AGENTS.md`, `.claude/skills/issues/SKILL.md`.
- **Jobs To Be Done** (Christensen et al., *Competing Against Luck*): frame user-facing work as the user's job before the means. [Christensen Institute](https://www.christenseninstitute.org/). Landed in `issues/AGENTS.md`, `.claude/skills/bbx-plan/TEMPLATE.md`.

### Easing equations, by Robert Penner

- **Source:** Robert Penner's easing equations, *Programming Macromedia Flash MX* (2002), chapter 7; [robertpenner.com/easing](http://robertpenner.com/easing/) (BSD license), as drawn at [easings.net](https://easings.net/).
- **What we took:** the sine, quad, cubic, quart, quint, expo, circ, back, elastic and bounce curves in their in, out and in-out forms.
- **Where it landed:** `dapple/src/core/ease.ts`

### Spring by feel, from Motion (after SwiftUI)

- **Source:** [Motion](https://motion.dev/docs/spring) (`motiondivision/motion`, MIT), `animation/generators/spring.mjs`; the bounce and duration model from Apple's SwiftUI.
- **What we took:** tuning a spring by `bounce` and `visualDuration`: stiffness `(2π / (1.2 · visualDuration))²` and damping ratio `1 − bounce`, solved in closed form.
- **Where it landed:** `dapple/src/core/motion/spring.ts`

### Sequence and Series local time, from Remotion

- **Source:** [Remotion](https://www.remotion.dev/docs/sequence) (`remotion-dev/remotion`, Remotion license; ideas only, no code), `<Sequence>` and `<Series>`.
- **What we took:** spans of time that start where the one before ended, with local time inside each; as typed values instead of components.
- **Where it landed:** `dapple/src/core/motion/span.ts` (`span`, `after`, `series`, `local`)

### OKLab, by Björn Ottosson

- **Source:** "A perceptual color space for image processing", 2020, [bottosson.github.io/posts/oklab](https://bottosson.github.io/posts/oklab/) (published color space).
- **What we took:** colors as OKLCH triples, mixed along straight lines in OKLab so hues don't swing through gray.
- **Where it landed:** `dapple/src/core/color.ts`

### Animation principles, by Frank Thomas and Ollie Johnston, and Richard Williams

- **Source:** *The Illusion of Life: Disney Animation* (1981); Richard Williams, *The Animator's Survival Kit* (2001), via secondary sources on the walk's contact, down, passing and up poses (books; ideas only).
- **What we took:** anticipation and follow-through in a hammer blow (wind-up, a hang at the top, recoil); a walk whose legs are widest at contact and whose body is lowest just after it.
- **Where it landed:** `dapple/src/core/creature.ts` (`strike`, `gait`)

### Periodic helpers, from Elm Playground

- **Source:** [evancz/elm-playground](https://github.com/evancz/elm-playground) (BSD-3-Clause), `wave` and `zigzag`.
- **What we took:** named waves of time with a period, low and high values; here in seconds with a phase.
- **Where it landed:** `dapple/src/core/motion/wave.ts`

### Errors a view hits in the browser, from Pi Roam

- **Source:** [earendil-works/pi](https://github.com/earendil-works/pi), `apps/roam` (MIT).
- **What we took:** the approach, no code: a browser error is mapped to the first line of the author's own code, repeats are merged, and new code clears the list, so the agent can read what people hit.
- **Where it landed:** `beebox/src/webapp/views/view-errors.ts`

## Licensed assets we redistribute

Code dependencies are not listed; their licenses travel in `node_modules`. This section is for assets we redistribute and display, where the license asks for a credit a person can find.

### Twemoji, by Twitter, Inc and other contributors

- **Package:** `@twemoji/svg`
- **License:** artwork [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/); code MIT
- **Used for:** a box's mark wherever a surface needs a raster rather than a character: the Apple touch icon, the web-app manifest icons, and notification icons (`beebox/src/core/box/icon.ts`, `beebox/src/lib/twemoji.ts`).
- **Why the artwork rather than a font:** librsvg renders emoji as monochrome line art, and the deployed server installs no emoji font, so drawing emoji as text would give a blank square in production. Twemoji ships each emoji as shapes, which need no font and come out in color at any size. There is no in-app credit today because the app has no About surface; if one is added, this credit belongs on it.

### Wake word models, by dscripka and the wakewords collection

- **Source:** [openWakeWord](https://github.com/dscripka/openWakeWord) by dscripka (two shared models, the speech embedding after Google's [speech_embedding](https://tfhub.dev/google/speech_embedding/1)); [home-assistant-wakewords-collection](https://github.com/fwartner/home-assistant-wakewords-collection) by Florian Wartner and contributors (three phrases).
- **License:** the shared models are [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), non-commercial. The collection is MIT as a whole, but it lists these phrases' own terms as unclear. The files are unchanged.
- **Used for:** starting dictation by a spoken phrase. Files, terms and checksums are in `beebox/src/frontend/src/lib/audio/wake-word/engine/models/README.md`.

### Kenney audio packs, by Kenney Vleugels

- **Source:** [kenney.nl](https://kenney.nl/assets) — Interface Sounds, Impact Sounds, RPG Audio, Casino Audio, Digital Audio, Music Jingles.
- **License:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (credit not required; given here).
- **Used for:** the recorded sounds a dapple figure plays by name (`kind: "sample"`). The selected originals and each pack's `License.txt` are in `dapple/sounds/kenney/`; `dapple/src/core/sound/library/catalog.ts` names them.
