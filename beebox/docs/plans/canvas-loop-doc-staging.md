---
title: "canvas-loop docs in stages: a small core, then topics on request"
status: draft
workstream: canvas-brushes
issues:
  - ../../../issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md
---
# canvas-loop docs in stages: a small core, then topics on request

Agents that write canvas-loop sketches read far more library text than agents that use D3, p5.js or PixiJS. This plan tests, in stages, a small always-read core doc, a one-line-per-feature index, and topic text that an agent asks for by name with a reason. Each stage changes one thing and runs against fixed briefs. The plan then keeps what the measurements support.

**Issues addressed:** [canvas-loop-agent-token-overhead](../../../issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md). Searched `issues/` for "TEA.md", "token", "entry point", "docs index" and "canvas-loop docs". Related, not resolved here: [canvas-loop-control-tab-order](../../../issues/docs-and-chores/2026-11-22-canvas-loop-control-tab-order.md) (a docs gap the topic files will carry, not fix). The sibling plan `beebox/docs/plans/canvas-loop-dev-diagnostics.md` (uncommitted when this plan was committed) owns the strict dev-run warnings (`cli run` exits 1 on any warning), the end-of-run idle summary, the keydown rule (its track 3: "document the existing one-per-press rule; no new field", `canvas-loop-dev-diagnostics.md:50`), the voice-drop warning, the lint change and the six idle gallery examples. Stage E depends on it.

## Design

No design section: the readers are agents that write sketches, not people using the box. Nothing a person sees in the box changes until the box-docs chunk, and that chunk changes only the text a box agent reads.

## Smallest fix and budget

**Smallest fix.** Write the core doc (about 2–3k tokens) with the index, and point `canvas-loop/AGENTS.md` at it. That is stage C. It needs no code. If stage C does as well as stage D, ship stage C and drop the `docs` command (see *Could this be simpler?*).

**Tracks.**
1. Measurement script and stage-A rerun (harness only, outside the repo).
2. Core doc and index (stages B and C).
3. `docs` command with a topic map (stage D).
4. Stage E runs, after the diagnostics plan lands.
5. Rollout: final doc places, pointers, box docs, knowledge audits.

**Estimated changed lines (additions plus deletions), repo only:**

| Kind | Lines | What |
|---|---|---|
| Source and tests | about 450 | `docs` command (about 150), topic map (about 80), tests (about 150), box-docs generator change (about 60), `view-members.test.ts` change (about 10) |
| Authored docs | about 300 | core doc (about 150), `canvas-loop/AGENTS.md` (about 15), knowledge audits (about 60), error-message doc references (about 20), plan updates |
| Generated output | 0 tracked | box docs are not tracked (`git ls-files beebox/box-docs` lists no `canvas-loop` file) |

Outside the repo, in the harness (`~/src/workstream-exhibits/canvas-brushes/head-to-head/`): the transcript script (about 300 lines), stage brief copies, two new briefs' interaction scripts, and the `REPO` path change in `tools/build.ts` and the template `tsconfig.json`. These do not count toward the repo figure.

Not a BIG CHANGE.

**Spread of changed signatures.** The topic map adds one new type, read by the `docs` command, its test, and the box-docs generator: 3 readers. `generateCanvasLoopDoc` (`beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:43`) has one caller (`beebox/src/core/docs-gen/package-docs/core.ts:69`).

**Run budget.** See *Rollout shape*, "Run cost".

## Stated preferences this plan trades against

- Boxholder, on the approach: "Instead of splitting the documents, we more start with very minimal documents and expand. But then we also have to get the corner cases (more obscure functionality) and the things the model doesn't know it doesn't know." The topic map serves sections of the existing files and does not split them.
- Boxholder: "Maybe we grow it in chunks. We don't ultimately lose a lot of the documentation we have, but we learn the shape of it." All existing text stays reachable; a test enforces this.
- Boxholder: "force them to say what they are looking for when opening a document." The `docs` command requires `--why`.
- Boxholder: "of course if they read a doc but got nothing from it, then that's hard to detect." The script uses two proxies (*Tracks*, track 1), and the plan says what they cannot see.
- Boxholder, on rules the signature already makes clear (for example `circle` taking a radius): no build got it wrong, so such rules are cut candidates. Decision rule R2 applies this.
- Research ([agent-doc-compression](../../../research/agent-doc-compression/README.md)): skip mechanical token pruning; a passive always-read index works; measure from transcripts; judge cost per successful task. This plan follows all four. It does not rewrite reference text, so it needs no identifier diff guard.
- Root `AGENTS.md`, "How much to do": this is a **plan** ask. No code is written here.
- Memory "Minimize invented concepts": the plan adds one new noun (topic). It drops the proposed run id (see *Ontology*).

## What already exists

- **The CLI.** `canvas-loop/package.json:66`: `"cli": "../bin/with-gpu node --import tsx src/headless/cli/main.ts",`. Every `cli` command takes the machine-wide GPU lock first (`bin/with-gpu:5`: `exec node --import tsx "$(dirname "$0")/with-slot.ts" --gpu -- "$@"`). A docs lookup must not wait behind a render, so the `docs` command is a separate package script. **Rebuild** (new script); reuse nothing from `main.ts` except the `CliError` type.
- **Command dispatch.** `canvas-loop/src/headless/cli/main.ts:142`: `const command = parsed.positionals[0];` and `:180`: `if (command !== "run") {` with the usage text. No `docs` command exists (searched `canvas-loop/src` for `"docs"`: no hit in `cli/`).
- **An env-var precedent.** `canvas-loop/src/headless/checkpoint/save.ts:20`: `export const CHECKPOINT_ENV = "CANVAS_LOOP_CHECKPOINTS";`. The `docs` log follows the same form for its location override.
- **Where agents are pointed today.** `canvas-loop/AGENTS.md:7`: "Reference, read before writing:" followed by a link to TEA.md and "(sketch contract;". This is the one line the stages change.
- **The two reference files.** `canvas-loop/TEA.md` is 62,346 bytes with 31 `##`/`###` sections; `canvas-loop/BRUSHES.md` is 34,021 bytes with 21 (`wc -c`, `grep -n "^#"`). The largest section is TEA.md "Pictures" at 4,604 bytes (section sizes from an `awk` pass over headings).
- **Runtime messages that cite doc sections.** `canvas-loop/src/scene/same-drawing.ts:249`: "Keep art that does not change in a \`v.picture\`: its body is recorded once and placed each frame (TEA.md, Pictures)." `canvas-loop/src/scene/errors.ts:22`: `export const PICTURES = "use v.picture({ key, width, height, deps }, body) and v.place(picture, x, y) (TEA.md, \"Pictures\")";`. Also `picture-calls.ts:114`, `:117`, `errors.ts:26`, `:29`, `same-drawing.ts:222`, `tea-load.ts:157` (searched `canvas-loop/src` for `TEA.md|BRUSHES.md` outside comments and examples: these 8 hits). **Reuse**: the section names stay valid because the files stay; rollout adds the topic name.
- **A test that reads both files.** `canvas-loop/test/docs/view-members.test.ts:27`: ``const documented = new Set([...`${read("TEA.md")}\n${read("BRUSHES.md")}`.matchAll(/\bv\.(\w+)/gu)].map((m) => m[1]));``. **Reuse as the model** for the index test: every `View` member must also appear in the core index.
- **Helper modules list.** `canvas-loop/src/core/helper-modules.ts:8`: `export const HELPERS = ["motion", "random", "geometry", "color", "creature"] as const;`. The index test reads it so each helper module has an index line.
- **Box docs.** `beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:43-44`: `export function generateCanvasLoopDoc(): string {` / `return shipped("TEA.md", "canvas-loop.md");`. Registered at `beebox/src/core/docs-gen/package-docs/core.ts:69` with `readWhen: "Writing a canvas-loop figure: the sketch contract, the drawing draw returns, styles, text, scopes, pictures, input, sound."`. Box agents read the whole of TEA.md under another name. Link rewriting precedent at `canvas-loop-doc.ts:27-33` (`boxLinks`). **Reuse** in rollout.
- **Box figure instructions.** `beebox/src/schemas/figure.ts:206-209`: "The drawing API … is in \`canvas-loop.md\`; brushes, paper, effects, glow, lighting and pictures in \`canvas-loop-brushes.md\` … Worked examples, one per technique, are in \`canvas-loop-examples.md\`."
- **Dev knowledge audits.** `beebox/src/dev/knowledge-audits.yaml:9855-9966`: ten `dev-cl-*` entries. Each has `should_read_any` naming `canvas-loop/TEA.md` or `BRUSHES.md` (for example `:9881`: `should_read_any: ["canvas-loop/TEA.md"]`). **Reuse** as the "nothing was lost" check; rollout widens `should_read_any`.
- **The harness.** `~/src/workstream-exhibits/canvas-brushes/head-to-head/` (outside the repo). `briefs/common.md:43`: "Read \`REPO/canvas-loop/AGENTS.md\` first; it points to the rest." `briefs/common.md:63` names TEA.md "Dual-export entries" and README.md "Size" for the canvas-loop-html build. `tools/env.ts:5`: `export const REPO = process.env.H2H_REPO ?? join(HOME, "src/beebox-worktrees/canvas-brushes");` but `tools/build.ts:25` hard-codes `const REPO = "<home>/src/beebox-worktrees/canvas-brushes";` (an absolute path; home directory elided here), and `templates/canvas-loop-html/tsconfig.json:10` hard-codes the canvas-loop source path. **Reuse**, with the `REPO` change in track 1.
- **Build transcripts.** The head-to-head build agents' JSONL transcripts are in this workstream's Claude Code session folder, `subagents/agent-*.jsonl`, with a `.meta.json` per agent whose `description` names the build (for example "H2H build: worksheet in canvas-loop"). They are private (they hold file contents) and stay outside the repo.

### What the existing transcripts show (measured for this plan)

A prototype script (`scratch/doc-staging/baseline.py`, not kept) read the canvas-loop build transcripts. Figures are tool-result text bytes ÷ 4.

| Build | Requests | Tool-result text | Docs read (TEA, BRUSHES, README, AGENTS, persisted copies) | `src/` reads | Images |
|---|---|---|---|---|---|
| worksheet canvas-loop | 34 | 24k | 11k | 4.3k + 3.4k examples | 16 |
| worksheet canvas-loop-html | — | 20k | 11k | 0.4k | 25 |
| physics run 1 | — | 32k | 15k | 5.7k | 36 |
| physics run 2 | — | 22k | 16k | 0.2k | 27 |
| fourier | — | 18k | 12k | 0.9k | 11 |
| character | — | 31k | 22k | 1.9k + 1.8k examples | 5 |
| dusk | — | 28k | 22k | 0.2k + 1.3k examples | 16 |
| worksheet D3 / p5 / PixiJS | 20 (D3) | 4.4–6k | 0 | 0 | 11–15 |

Four findings change the plan:

1. **`cat TEA.md` did not put TEA.md in context.** Claude Code saved any Bash output over about 30,000 characters to a file and showed a 2 KB preview (`<persisted-output> Output too large (58.8KB). Full output saved to: …tool-results/bq5jvg32i.txt … Preview (first 2KB)`). The largest inline Bash result in all 434 subagent transcripts was 29,939 characters; the smallest saved one was 29.3 KB. The fourier, character and dusk agents then read the saved file with `Read` (8.9k, 20.6k and 18.9k tokens). The worksheet agent instead grepped headings and read sections with `sed`. So "every agent read TEA.md whole" (issue) is true for some builds in two steps and false for others. **Consequence:** a topic must print under about 24,000 characters, or it arrives as a 2 KB preview.
2. **The issue's "turns" are transcript lines.** The worksheet build has 59 assistant lines and 34 distinct API requests (distinct `message.id`). The issue's 61 is close to the line count. The script counts requests.
3. **The process "tokens" figure is the final context size.** The worksheet build's last request held 131,525 tokens; `results/process.tsv` reports 132,537. The tokens actually processed were 3,112,578 cache reads, 111,588 cache writes and 32,603 output tokens. Cache reads dominate, so a doc read early costs once per later request. The script reports all four figures.
4. **The existing runs are not a clean baseline.** They ran at about 00:39 local time on 2026-11-22. The same-drawing warning landed later (`git log -1 9d169f51a`: `2026-11-22 08:56:05 -0600`). And `briefs/common.md:63` names TEA.md sections, which a stage brief must not do. Stage A is rerun.

## Prior art (external)

From [agent-doc-compression](../../../research/agent-doc-compression/README.md), not re-surveyed:

- Vercel, passive docs index vs skills: 100% vs 79% pass with an always-loaded index ([blog](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals)). **Adopted** as stage C. The `docs` command adds a step that the agent must decide to take, which is the failure Vercel saw; stage D tests whether a named topic in an always-read index avoids it.
- Anthropic skill guide: references one level deep; watch which files are never read and which are read every time ([guide](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)). **Adopted** as decision rules R1 and R3.
- "Token Reduction Is Not Cost Reduction" ([arXiv 2607.12161](https://arxiv.org/abs/2607.12161)): token cuts raised cost when agents made up the difference with turns. **Adopted** as rule R0 (cost per successful build, requests counted).
- Mintlify llms.txt benchmark: a link map beat inlining ([benchmark](https://mintlify.com/blog/llms-txt-agent-benchmark)). Evaluated only.
- Claude Code saves large tool output to a file with a 2 KB preview. Observed in our transcripts (above); no vendor doc was searched. This is why topics have a size cap.

No adopted item copies code, so no ACKNOWLEDGEMENTS.md entry.

## Ontology

- **Core doc** (new). The one file a sketch-writing agent reads whole before writing. About 2–3k tokens. Holds the TEA loop, the docs-only rules where the model's default is wrong, and (from stage C) the capability index. Identified by its path. It is NOT a summary of TEA.md and NOT a replacement for it. Points at: topics (stage D) or TEA.md/BRUSHES.md sections (stage C).
- **Capability index** (new). Lines in the core doc, one per feature: the names a sketch would call, and where to read more. Names only, no prose about use. It is NOT the topic list printed by `docs` with no topic; in stage D each index line ends with a topic name.
- **Topic** (new). A named list of existing sections from TEA.md and BRUSHES.md, served together by the `docs` command. Identified by a lowercase name (`pictures`, `sound`). It is NOT a file: the text stays in TEA.md and BRUSHES.md. This differs from the requested shape ("topic files … moved"); see *Open design questions* 4. It is NOT a section: one topic holds one or more sections.
- **Topic map** (new). The TypeScript constant that lists every topic: name, one-line description, sections. Source of truth for the `docs` command, its tests and (rollout) box docs.
- **Section** (existing). A `##` or `###` heading line in TEA.md or BRUSHES.md and the text up to the next heading of any level. Sections never overlap: `## Drawing` is its 2,149 bytes of intro, not the 30,578 bytes up to `## Motion helpers`. A topic that wants a parent and its children lists each. Named by its heading text, as the runtime messages already do ("TEA.md, Pictures"). Each file's text before its first `##` is one more section, named `intro`.
- **Why** (new). The free text an agent passes with `--why`. Stored in the docs log. It is NOT checked against the topic.
- **Miss** (new). A `docs` call whose topic name matches no topic. Stored in the docs log with its why.
- **Docs log** (new). Append-only JSONL file, one line per `docs` call: time, topic, why, hit or miss, working directory. Not tracked in git.
- **Stage** (plan-only noun, not in code). One doc configuration under test, A–E. Lives as a commit in a stage checkout.
- **Run id** (proposed, dropped). The transcript already holds each `docs` command, its `--why` and its output. In experiments the transcript is the record. Outside experiments a log line's time and directory are enough to group calls. A run id would be a second key for the same thing.
- **Doc failure** (measurement term). In one build: a topic read, then a `src/` read or a TEA.md/BRUSHES.md grep on the same topic later in the build.
- **Unused read** (measurement term). A topic read whose identifiers (backticked names in its sections) do not appear in the final sketch.

## Tracks / scope

### Track 1: measurement script and stage-A rerun

- **What.** A TypeScript script in the harness, `tools/doc-use.ts`, that reads build transcripts and reports doc use. Then rerun stage A on a pinned commit with doc-neutral briefs, 2 runs per brief.
- **Why.** The issue's figures were made by hand and mix units (see "What the existing transcripts show"). The existing runs predate the same-drawing warning and used a brief that names TEA.md sections.
- **Direction.**
  - Input: one or more `agent-*.jsonl` paths, or a session folder plus a `description` filter on `.meta.json`.
  - Per build it reports:
    - requests (distinct `message.id`), tool calls, images;
    - input, cache-write, cache-read and output tokens summed over requests, and the final request's context size;
    - tool-result text bytes, split by source: brief, core doc, `docs` command output by topic, TEA.md/BRUSHES.md/README.md by section (line ranges from `sed -n a,bp`, `grep -n`, `Read` offsets, mapped onto headings), `src/examples/`, other `src/` by topic, persisted-output files, other;
    - every `--why` and every miss, verbatim;
    - doc failures and unused reads (Ontology), as leads for manual reading, not as decisions. A source read after a topic read may be a check, not a gap; an identifier in the sketch may predate the read; a rule such as "return the same model when idle" leaves no identifier. The source-to-topic table starts with the paths seen in existing transcripts (`src/browser/`, `src/core/sound/`, `src/core/creature.ts`, `src/examples/`) and grows only when an unmapped read appears;
    - direct reads of TEA.md or BRUSHES.md in stages that point elsewhere ("bypass").
  - A source-to-topic table maps `src/` paths onto topics (for example `src/core/sound/` → `sound`, `src/browser/` → `embedding`). It lives beside the script.
  - Output: one Markdown table per stage plus a JSON file. No private file content in the output; paths, counts and why texts only.
  - Harness change: one stage root drives every path. `tools/build.ts:25` takes `REPO` from `H2H_REPO`, as `tools/env.ts:5` already does. `npm run new` writes the build's `tsconfig.json` from the template with `REPO` substituted (the template hard-codes it in `typeRoots` at `:7` and three `paths` aliases at `:10-12`). The stage brief names the stage root in every command it shows (headless `cli run`, `bin/browse`, `bin/with-gpu`).
  - Stage preflight (fails closed): before a stage's builds, scaffold `builds/preflight/canvas-loop-html` against the stage root and check that the docs the brief names, `cli run`, `tsc` path resolution and the esbuild inputs (esbuild metafile) all resolve inside that root. Record the stage commit (`git -C <root> rev-parse HEAD`) with each build. The script also flags any canvas-loop path read outside the stage root.
  - Stage brief copies: `briefs/stage/common.md` is `briefs/common.md` with the TEA.md/README.md section names at `:63` removed. Every stage, A included, uses it.
- **Vocabulary lock-ins.** None in the repo.
- **Depends on.**
  - Transcript shape: `type`, `message.id`, `message.usage`, `tool_use` / `tool_result` blocks. Verified by running the prototype on 10 transcripts (output above).
  - Persisted-output behaviour and its threshold: verified from all 434 subagent transcripts (largest inline Bash 29,939 characters; smallest persisted 29.3 KB).
  - Stage checkouts work with the harness: UNVERIFIED. `briefs/common.md:43` and `:63`, `tools/build.ts:25` and the template `tsconfig.json:7-12` name the repo path; the change above removes each. The stage preflight proves it.
- **First implementation chunk.** Write `tools/doc-use.ts` and its source-to-topic table. Run it on the 7 existing canvas-loop transcripts and the 3 worksheet D3/p5/PixiJS transcripts. Done when its doc-byte totals match the prototype's within 5% and it prints the requests figure for every build.

### Track 2: core doc and index (stages B and C)

- **What.** Write `canvas-loop/START.md`, the core doc. Stage B: the loop and the docs-only rules, and one line saying the full reference is TEA.md and BRUSHES.md: list their headings with `grep -n "^#"` and read the sections you need. Stage C: B plus the capability index, each line naming a TEA.md or BRUSHES.md section.
- **Why.** Agents read 11–22k tokens of docs per build. The research recommends a passive index; the inventory names the rules no diagnostic can teach.
- **Direction.** Contents of the core:
  1. The TEA loop in under 20 lines: exports, `update` returns a new model, `draw` returns the drawing, file name `*-tea.ts`, `cli run` and reading `transcript.md`.
  2. Docs-only rules where the default is wrong, from `research/agent-doc-compression/diagnostics-inventory.md` "Docs-only rules" (the items marked **core**): state only in the model; in a browser `draw` runs only when the model is a new object, a param changed or input arrived (`TEA.md:113-114`), so a clock in the model redraws every frame; static art in `v.picture`; `rect`/`roundRect`/`text` with `w` take a top-left; time in seconds; hits need a `name`, a ring needs `fill: "transparent"`; embed with `mountSketch` for HTML prose and reflow. The radius rule for `circle` is held back for rule R2 (stage B runs without it).
  3. Stage C only: the index. One line per feature group, names only. Sources: the inventory's "Unknown unknowns" list, `HELPERS` (`helper-modules.ts:8`), and every `View` member. Example form: `sound: export function sound(model) returning voices (pluck, noise, tone), instruments, u.scaleNote, recorded sounds — TEA.md "Sound"`. Sound is an optional sketch export, not a `Util` member (`TEA.md:782-783`: "An optional `sound(model, p)` export returns the sounds the model holds, as voices.").
  - Index correctness: the completeness test (track 3) proves only that names are present. Before stage C runs, check by hand that each index line's names exist (in `src/core/tea.ts` `View`/`Util`, a helper module, or a sketch export) and that the named section explains them. Spot-check the routes the two briefs need: sound, host params, `/random`, `/motion`, pictures, own shader.
  - `canvas-loop/AGENTS.md:7-10` changes to: "Before writing a sketch, read START.md whole. Do not read TEA.md or BRUSHES.md whole; read the sections you need." (START.md linked.) Stage C adds "START.md's index names the section for each feature." The rest of AGENTS.md is for people changing the renderer and stays.
  - Size cap: the core is at most 12,000 characters (about 3k tokens). A test enforces it.
- **Vocabulary lock-ins.** The file name `START.md` (provisional; see *Open design questions*).
- **Depends on.**
  - `AGENTS.md` is the agent's first read: `briefs/common.md:43` says so, and every canvas-loop transcript reads it in its second or third tool call (verified in the 7 transcripts: call 2 in six, call 3 in the canvas-loop-html build).
  - The inventory's rule list: it is a research doc (a lead). Each rule's TEA.md line was checked while writing the core; the inventory's line numbers (for example T:253 for radius) are the reference.
- **First implementation chunk.** Stage-B commit: `START.md` with parts 1 and 2, the `AGENTS.md:7-10` change, and a test in `canvas-loop/test/docs/` that the core is under 12,000 characters. No open questions inside it.

### Track 3: `docs` command and topic map (stage D)

- **What.** A package script that prints one topic's sections, requires a reason, and logs each call. Stage D changes each index line's pointer from a TEA.md section to a topic name, and the AGENTS.md line to name the command.
- **Why.** Sections are spread over two files and are reached today by `grep` and `sed -n` ranges that cost turns. A named topic is one call. The required why records what the agent wanted, which a transcript of `sed -n 780,930p TEA.md` does not.
- **Direction.**
  - `canvas-loop/package.json`: `"docs": "node --import tsx src/headless/cli/docs.ts"`. No `bin/with-gpu`.
  - Usage, as the core doc prints it: `pnpm --dir canvas-loop -s run docs <topic> --why "<what you need>"`.
  - `canvas-loop/src/headless/docs/topics.ts`: `export const TOPICS: readonly Topic[]`, where `interface Topic { name: string; line: string; sections: readonly { file: "TEA.md" | "BRUSHES.md"; heading: string }[] }`. `heading` is the full heading line, for example `"### Pictures"`, or `"intro"`. A section is the heading line to the next heading of any level (Ontology).
  - Behaviour:
    - `docs <topic> --why "<text>"`: print `# <topic>` and the source line (`from TEA.md "Pictures"; BRUSHES.md "Animation and pictures"`), then each section verbatim. Relative links to a section that belongs to a topic are rewritten to `(docs <topic>)`, as `boxLinks` does at `canvas-loop-doc.ts:27-33`. Text is not changed.
    - `docs` with no topic: print each topic's name and line. No why needed. Logged as a list call.
    - `docs <topic>` without `--why`: exit 1 with `docs needs --why "<what you need>"` and the usage line. Not logged.
    - Unknown topic: exit 1. Print `no topic "<x>"`, the topic list, and up to 10 headings or index lines that contain any word of `<x>` or of the why, each with its topic. Logged as a miss.
  - Log: one JSON line per call to `canvas-loop/.docs-log.jsonl` (added to `canvas-loop/.gitignore`), or to the file named by `CANVAS_LOOP_DOCS_LOG`. Fields: `time`, `topic`, `why`, `result` (`hit`, `miss`, `list`), `cwd`. The experiment does not read it: the transcript holds each call. It is for ordinary sessions after rollout. Concurrent appends from parallel builds may interleave; nothing in the experiment depends on the file. Whether the log is on by default is *Open design questions* 5.
  - Invocation: `cli docs` (the requested form) runs under the GPU lock, because `package.json:66` wraps all of `cli` in `bin/with-gpu` before Node starts; a branch in `main.ts` cannot dispatch before the lock. So the plan uses a separate `docs` script. See *Open design questions* 5.
  - First topic map (sizes from the heading `awk` pass; each well under 24,000 characters):

    | Topic | Sections | Bytes |
    |---|---|---|
    | contract | TEA intro, Contract, The `Msg` union, Frame-N guarantee, Events file, The discipline, Worked example | about 9.3k |
    | drawing | Drawing, Mistakes and what you see, Styles, Shapes, Other `View` members | about 10.4k |
    | text | Text | 4.5k |
    | layout | Scopes, Layout | 4.3k |
    | pictures | Pictures; BRUSHES Animation and pictures, Recipes | 9.2k |
    | images | Images | 4.2k |
    | input | Names and hits, Params reference, Inputs over the canvas, Activity | 6.0k |
    | motion | Motion helpers, Helpers | 6.5k |
    | sound | Sound and its 5 subsections | 8.3k |
    | embedding | Dual-export entries, Engagement verdicts | 3.6k |
    | performance | Performance; BRUSHES Seeing what you made, Cost warnings | 6.0k |
    | brushes | BRUSHES intro, Shapes, Shape helpers, Brushes, Colour variation, Smudge and wet paint, Gestures | about 9.5k |
    | effects | Paper, Groups, blend, erase, Effects, Your own shader, Making something glow | about 9.9k |
    | light | Lighting, Gradients, Colour tips, Faint marks, Transforms, Determinism | 5.3k |

  - README.md (running, events file, capture) is not in the map. It is 18,432 bytes and serves running, not writing. Agents read it in every build today (0.4–2.5k tokens). Left as is; a later topic if R3 shows it.
  - Tests (`canvas-loop/test/docs/topics.test.ts`):
    - every line of TEA.md and BRUSHES.md is printed by exactly one topic (the spans tile each file with no gap and no overlap);
    - every topic's printed output, header included, is under 24,000 characters;
    - every topic name appears in the core index (stage D on);
    - every `View` member (as `view-members.test.ts` reads them) and every `HELPERS` entry appears in the core index;
    - the command: hit, list, missing why, miss (log line written to a temp `CANVAS_LOOP_DOCS_LOG`).
- **Vocabulary lock-ins.** The command name `docs`, the flag `--why`, the topic names above, the log fields.
- **Depends on.**
  - The GPU lock wraps `cli`: `canvas-loop/package.json:66` (quoted above).
  - The 30,000-character inline limit: measured (Track 1, Depends on).
  - Headings are unique within each file: verified by `grep -n "^#" TEA.md BRUSHES.md` (31 and 21 headings; no duplicate text within a file; "Shapes" appears in both files, so `file` is part of the key).
  - `yaml` is not needed: the map is a TS constant.
- **First implementation chunk.** `topics.ts`, `docs.ts`, the package script, `.gitignore` line, and `topics.test.ts`. Then the stage-D commit changes the index pointers and the AGENTS.md line.

### Track 4: stage E

- **What.** Stage D's docs on a checkout where the diagnostics plan has landed. No doc change.
- **Why.** Tests whether runtime warnings cut check rounds and doc reads after D.
- **Direction.** Apply the diagnostics plan's runtime commits (tracks 1, 2 and 4: strict headless warnings, end-of-run summary, voice-drop warning) as a pinned diff onto the stage-D checkout. Leave out its doc, example and lint changes, so E changes runtime feedback only. Record which E builds saw a diagnostic and acted on it. Run 2 builds per brief.
- **Depends on.** The diagnostics plan's track list, `canvas-loop-dev-diagnostics.md:47-52` (read). Whether its runtime commits apply cleanly without its doc commits: UNVERIFIED until it lands.
- **First implementation chunk.** None until the diagnostics plan lands.

### Track 5: rollout

- **What.** Make the winning stage the normal docs for dev agents and box agents, and check that nothing was lost.
- **Direction.**
  - **Dev agents.** `canvas-loop/AGENTS.md` keeps the stage's pointer line. TEA.md and BRUSHES.md stay where they are as the source text.
  - **Runtime messages.** The 8 messages that cite `(TEA.md, Pictures)` and similar keep the fix they name and the section name. They do not name the `docs` command: the same messages reach box authors, who cannot run it. A test reads the cited heading from each message and checks that it exists in TEA.md or BRUSHES.md.
  - **`view-members.test.ts:27`** is unchanged: the files still exist.
  - **Box agents, first step (either winner).** A box-specific core as `canvas-loop.md`, with its index naming sections of the existing full references, which ship under a new name (`canvas-loop-reference.md` for TEA.md; `canvas-loop-brushes.md` unchanged). Box agents read files; they cannot run `pnpm --dir canvas-loop`. Link rewriting must follow the move: `boxLinks` (`canvas-loop-doc.ts:27-33`) today sends `./TEA.md#styles` to `canvas-loop.md#styles`, which would then miss; it must point at `canvas-loop-reference.md`. Plain-text section names in `figure.ts:206-209` and the examples preamble (`EXAMPLES_NOTE`, `canvas-loop-doc.ts:53-58`) are updated by hand. A test checks every generated link target and anchor. The packed-install fallback (`shipped`, `canvas-loop-doc.ts:36-41`) needs the new file name in `box-docs/`.
  - **Box topic files (later, only if stage D wins).** One generated file per topic. `engineDocEntries()` (`core.ts:165`) feeds both the box-docs index and the public docs export, so files outside the index need a change to how those lists are built. Deferred: *Open design questions* 2.
  - **Knowledge audits.** Keep each `dev-cl-*` entry's answer checks. Do not add START.md to `should_read_any`: a read of the core would then pass an audit whose answer lives in a topic. Where the winning path is the `docs` command, use `bash_contains` (`test-suite-schema.ts:68`). Update stale expectations. Add entries for the new path (see *Knowledge audits*). Run all `dev-cl-*` entries; each must still answer right.
- **Depends on.** `EngineDocEntry` carries `readWhen: string` (`core.ts:154-157`: "One line for an index: when an agent should open this doc."), so every entry today is indexed. The same function feeds the public export: `beebox/src/scripts/export-box-docs.ts:13` imports `engineDocEntries` (read); how the export uses it is UNVERIFIED.
- **First implementation chunk.** After the stage decision. Not part of the experiment.

## Could this be simpler?

- **Simplest version: stage C only.** A core doc with the index pointing at TEA.md sections, and no command. It needs no code. It fails if agents still grep and `sed` across TEA.md and BRUSHES.md to find what a section line names, at a cost in requests. That is what stage D tests, and the command is built only if stage-C transcripts show that hunting (rule R5).
- **Cruder still: tell agents not to read TEA.md whole.** One line in AGENTS.md. The worksheet transcript shows the agent already read sections, not the whole file, and still read 11k tokens. A line alone changes little; it is part of stage B.
- **Split files instead of a topic map.** Splitting moves text, breaks the 8 runtime message references, the box-docs generator and `view-members.test.ts`, and makes regrouping a topic a file move. The map regroups by editing one constant and keeps one source. The map costs one command and a coverage test.
- **What the stages buy.** One change per stage lets the result name its cause. Fewer stages would merge the core's effect with the index's effect, which the research says can move in opposite directions (Vercel's index helped; Anthropic's nested links hurt).

## Subplans

None. The briefs are part of track 1's harness work, outside the repo.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A section is left out of every topic after TEA.md gains a heading | Planned: coverage test | Test fails at commit | Clear |
| A topic grows over 30,000 characters and arrives as a 2 KB preview | Planned: size test (24,000 cap) | Test fails | Clear |
| Agent runs `docs` without `--why` | Planned: command test | Exit 1 with the form | Clear, costs one request |
| Agent asks for a topic name that does not exist | Planned: command test | Miss output lists topics and matching headings; logged | Clear |
| Agent ignores START.md and reads TEA.md whole (bypass) | Script counts bypass reads | None in code; decision rule R4 | Visible in measurement only |
| Agent reads a topic and gets nothing from it | Script: doc failures and unused reads | None | Partly silent (see below) |
| A stage checkout builds against the wrong canvas-loop source | Stage preflight checks docs, `cli run`, `tsc` paths and esbuild inputs | One stage root; commit recorded per build | Clear (preflight fails closed) |
| Docs log write fails (read-only dir) | Planned: command test | Print a one-line warning to stderr and still print the topic | Clear |
| An index line names a call that does not exist (as an early draft did with `u.sound`) | Hand check before stage C | Fix the line | Silent until an agent fails to find it |
| A build passes the checklist with hand-written helpers in place of the library's | Scorecard capability columns | Counted as not discovered | Clear in the scorecard |
| A rule moved out of the core is then broken in builds | Script cannot see this; judge or code review | Rule R2 restores it | Silent until a build is read |

> **Critical gap:** a topic read that changed nothing. The two proxies see a read followed by a source read, and a read whose names never reach the sketch. They do not see a read that confirmed what the agent already planned, or a read that misled it into a valid but worse sketch. Accepted as a risk: the plan does not cut a section on this signal alone. A cut needs a removal run (rule R3).

> **Critical gap:** a stage checkout that silently resolves canvas-loop from the main worktree. Then all stages measure the same docs. Fixed in the plan: one stage root drives every path, the stage preflight fails closed, each build records its commit, and the script flags any canvas-loop read outside the stage root.

## Agent-flow / user-flow edge cases

**Walk 1: a stage-D build agent, way in.**
1. The driving session starts a subagent with the stage brief: build directory, stage checkout path as `REPO`, `briefs/stage/common.md`.
2. The agent reads `REPO/canvas-loop/AGENTS.md` (as `briefs/common.md:43` tells it). The changed line points to `START.md`.
3. The agent reads `START.md` (under 12,000 characters, inline).
4. It needs sound. The index line reads `sound: … — docs sound`. It runs `pnpm --dir <REPO>/canvas-loop -s run docs sound --why "landing chime on each block"`. `docs.ts` reads TEA.md, cuts the sound sections, prints them, and appends a log line to `<REPO>/canvas-loop/.docs-log.jsonl`.
5. It writes `sketch.ts`, runs `cli run` (which takes the GPU lock), reads `transcript.md` and frames.
6. It runs the acceptance check and writes `REPORT.md`.

**Way out.** The script reads the transcript. Step 4's command, why and output are in it. The log file stays in the stage checkout and is deleted with it. The build directory stays in the harness.

**Walk 2: an ordinary dev session after rollout.** The session reads `canvas-loop/AGENTS.md`, then START.md, then calls `docs`. The log grows in `canvas-loop/.docs-log.jsonl`. Nothing reads it automatically. A person or agent reviewing doc gaps reads it and clears it by deleting the file. No other event clears it.

**Walk 3: a box agent after rollout (stage D wins).** `bbx docs refresh` regenerates `canvas-loop.md` (the core) and `canvas-loop-<topic>.md`. The figure schema text (`figure.ts:206-209`) points at `canvas-loop.md`. The agent reads the core, then the topic file the index names. No why is recorded: box agents read files. Way out: the next refresh rewrites the files.

**Checklist.**
- Wrong tag / wrong field: an agent picks `drawing` when it needs `layout`. ADDRESSED: each index line names its calls, so the name the agent searches for leads to one topic; the miss output searches headings.
- Stale ref: a runtime message names a section that was renamed. ADDRESSED in rollout: the message test.
- Two agents touching the same card: four build agents of one stage append to one docs log. ADDRESSED: lines may interleave; the experiment reads transcripts, not the log.
- Hand-edit drift: someone adds a `###` to TEA.md and forgets the map. ADDRESSED: coverage test.
- Fabricated free-form value: the why is free text and may be vague ("need info"). ADDRESSED as a measurement note: the script lists whys; nothing depends on their content.
- Validation error UX: missing `--why` and unknown topic print the exact form and the list. ADDRESSED (track 3).
- Partial migration / transition state: during the experiment, main keeps today's docs; only stage checkouts change. Mid-rollout, dev agents may get START.md while box docs still ship TEA.md whole. ADDRESSED: both paths keep all text reachable.
- Stored state that never clears: the docs log. Cleared only by deleting the file. It must not be cleared by `cli run`'s `--out` emptying, so it does not live in `out/`.

## NOT in scope

- Rewriting TEA.md or BRUSHES.md into a terser style. The research's trial 2 (identifier-preserving rewrite) waits until the stage results show which sections are read.
- The diagnostics themselves: owned by `canvas-loop-dev-diagnostics.md`.
- A `bbx` command for box agents to ask for a topic with a why. Box agents read files; adding logging there is a separate decision after the dev results.
- Splitting README.md. It is read in small amounts today.
- New judging methods. Quality is judged only for large gaps (see *Rollout shape*).
- Runs of D3, p5.js or PixiJS. The existing runs stay the reference for "a library the model knows".
- A run id. See *Ontology*.

## Open design questions

1. **The core doc's final name.** `START.md` during the experiment. Lean: keep `START.md`; renaming TEA.md would break the 8 runtime messages and every audit.
2. **Box topic files and the box-docs index.** If each box doc needs a `readWhen` line, 14 lines join the always-read box index. Lean: one `readWhen` for `canvas-loop.md` only, and topic files named from inside the core, if the generator allows unlisted files; otherwise keep box docs on the stage-C shape.
3. **A third run per cell.** Lean: run a third build only when the two runs of a cell disagree in direction against the previous stage.
4. **Topic files or a topic map (boxholder decision).** The requested shape says topic files made from moved text. This plan serves sections of TEA.md and BRUSHES.md through a map instead: no text moves, the 8 runtime messages, `boxLinks`, `view-members.test.ts` and the audits keep working, and regrouping is a one-line edit. The cost: an agent cannot `Read` a topic as a file in a dev session; it must run the command. Lean: the map during the experiment; revisit at rollout if box topic files are built (they would be generated files either way).
5. **Command form and log default (boxholder decision).** Requested: `cli docs`. That form waits for the GPU lock (`package.json:66`). Options: a separate `docs` script (this plan's lean: no lock, one more script name), or `cli docs` with `bin/with-gpu` moved inside `main.ts` for the commands that need it (wider change to a shared launcher). Log: on by default in a gitignored file (lean, as requested: "logs unmatched queries as misses"), or opt-in through `CANVAS_LOOP_DOCS_LOG` like `CANVAS_LOOP_CHECKPOINTS`.

## Knowledge audits

New agent-facing concepts: the core doc, the `docs` command with `--why`, topic names. Entries for `beebox/src/dev/knowledge-audits.yaml` (surface `dev`):

- `dev-cl-docs-start`: "You're about to write a canvas-loop sketch. What do you read first, and how do you get the details on sound?" `knows_directly`. Correct: names START.md and the winning stage's path to sound (`docs sound --why` with `bash_contains` if D wins; the TEA.md "Sound" section if C wins). Fails if it reads TEA.md whole.
- `dev-cl-docs-unknown`: "A canvas-loop sketch needs a seeded random scatter and an eased transition. Which helpers exist, and where are they documented?" `knows_directly`. Correct: `/random` (`rng`, `hash`) and `/motion` (`smoothstep`, `spring`), found from the index. Fails if it writes its own LCG.
- Existing entries (`knowledge-audits.yaml:9855-9966`): keep `should_read_any` on the file that holds each answer; add `bash_contains` for the `docs` call where D wins. Fix stale expectations: `dev-cl-contract` expects "TEA.md" in the answer (`correct_contains: ["TEA.md"]`), and `dev-cl-images` says "JPEG not yet" while `TEA.md:507` lists JPEG. Run all twelve before landing: `pnpm knowledge-audit run --dev --filter dev-cl-`. Record a status comment.
- Box surface: after the box-docs chunk, one `knows_directly` box audit that a figure-writing box agent reads `canvas-loop.md` first and the reference section its index names second.

## What will hold this after it ships

- **Unit tests** (`canvas-loop/test/docs/`, node test runner, cheap): coverage, size caps, index completeness against `View` and `HELPERS`, command behaviour, runtime-message headings. These catch drift as TEA.md grows.
- **Knowledge audits** (real model, minutes each): that agents find START.md and use `docs`. Run when the docs change.
- **The measurement script** (harness, outside the repo): reused for any later docs change. It is not a regression anchor; it is a tool for the next experiment.
- No new test tier.

## Implementation order

1. Track 1: harness `REPO` change; `briefs/stage/`; `tools/doc-use.ts`; run on existing transcripts. (Harness only.)
2. The second brief and its interaction script (see *Rollout shape*). (Harness only.)
3. Stage A rerun: a stage checkout at the current commit (call it `A`), 2 builds × 2 briefs.
4. Stage-B commit (core without index) on a branch `doc-stage-b`; checkout; 4 builds.
5. Stage-C commit (index added); checkout; 4 builds.
6. Analyse A–C. Apply R5. If D goes ahead: track 3 code commit plus stage-D docs commit; checkout; 4 builds.
7. Analysis and decision (rules R0–R5); removal runs if R3 triggers; record results in this plan.
8. Stage E after the diagnostics plan lands; 4 builds.
9. Rollout chunks: core and pointer on the worktree branch; runtime messages; box docs; knowledge audits.

Before fixing paths: run `pnpm --dir beebox layout-check --explain canvas-loop/src/headless` with stubs at `src/headless/docs/topics.ts` and `src/headless/cli/docs.ts`, and `pnpm --dir beebox doc-check` on each docs commit.

Stage checkouts: `git worktree add --detach <H2H>/doc-staging/checkouts/<stage> <commit>`, then `pnpm install --offline` there. They live outside `~/src/beebox-worktrees/`, so the managed-worktree tools ignore them. They are removed with `git worktree remove` after the stage's builds. Stage branches are local and are not merged.

## Rollout shape

**Stages.** B→C changes one thing (the index). A→B and C→D each compare whole approaches: A→B changes the material and the reading instruction; C→D changes the access path, the grouping of returned text and adds the required why. D→E changes runtime feedback only (track 4). Results are reported with those labels.

| Stage | Docs the agent is pointed at | What changes from the previous stage | Code |
|---|---|---|---|
| A | AGENTS.md → TEA.md, README.md, BRUSHES.md (today) | Rerun of today's docs on a pinned commit with the doc-neutral brief | current |
| B | AGENTS.md → START.md: loop and docs-only rules; "read TEA.md by section" | The core in front of the full reference | current |
| C | B + capability index naming TEA.md/BRUSHES.md sections | The index | current |
| D | C, index lines name topics; reference through `docs <topic> --why` | Access path: topic command instead of section reads | + `docs` command |
| E | D | Runtime diagnostics from the sibling plan | + diagnostics |

The existing head-to-head runs stay as a reference column, not a stage.

**Briefs.**
- **Worksheet**, unchanged (`briefs/worksheet.md`), built as canvas-loop-html. This avoids the shared router that `cli page` needs, and it is the setup that met reflow.
- **Music box** (new). A small hand-cranked music box in an HTML page with a canvas-loop figure. It needs less-used features without naming them: notes from a scale on key or click (instruments, `u.scaleNote`), a warm lamp whose light shimmers with a hand-written per-pixel effect (own shader), a wooden cabinet that never changes (picture), a seeded scatter of dust motes (`/random`), an eased lid opening (`/motion`), and a label typed into a field that the figure shows (params from HTML). Checklist and interaction script as the other briefs. "Text along a path" was proposed; canvas-loop has no such call (searched TEA.md and BRUSHES.md for "along a path", "textPath", "text on a path": no hit), so it would test a gap, not a doc. It is left out.

**Runs.** 2 per brief per stage: 5 stages × 2 briefs × 2 = 20 builds. Removal runs (rule R3): up to 4 more. Total up to 24 builds.

**Run cost.** From the existing canvas-loop builds:
- Final context per build: 95k–178k (`results/process.tsv`), median about 124k. 24 builds: about 3M tokens by that figure.
- Tokens processed per build (from transcript usage): the worksheet build processed 3.1M cache reads, 0.11M cache writes, 0.03M output. Take 1.5–3.2M per build. 24 builds: about 35–75M tokens processed, about 95% of them cache reads, plus about 0.7M output tokens.
- Judging: none by default (below). A cross-model judge only for a large gap: about 1–2 calls per stage at most.
- Dollar cost is not computed here; the script reports the cache split so it can be priced.

**Scorecard per build** (fixed before stage A runs). Two column groups:
- *Required behaviour*: each brief checklist item, met / partly / not met. Audio from the harness's audio-start count in the acceptance pass, not from stills. Motion and timing from the acceptance script's latency and the video pass.
- *Discovered capabilities*: for the music box, whether the sketch uses `u.scaleNote` or an instrument, an own shader, `v.picture` for the cabinet, `/random`, `/motion`, and HTML-driven params; for the worksheet, `mountSketch` host params and `v.picture` for static art. Read from the sketch source. A hand-written alternative still meets the required behaviour; it counts as a capability not discovered.

**Measurement per build.** From `tools/doc-use.ts`: requests, tool calls, images, the four token figures, doc bytes by topic or section, source reads by topic, bypass reads, doc failures, unused reads, whys and misses. From the harness: `npm run measure -- … --accept` pass or fail. Completeness: the driving session checks each brief's checklist against the stills and `REPORT.md` and marks each item met, partly or not met. Quality: no judge, unless a stage's build misses a checklist item that every stage-A build met, or the stills show an obvious drop. Then one cross-model judge compares that build with a stage-A build from full-size stills.

**Decision rules.**
- **R0 (stage comparison).** Gate first: every build of the stage passes acceptance and meets the checklist items the stage-A builds of the same brief met. A stage that fails the gate loses. Primary measure, fixed now: tokens processed (input + cache write + cache read + output) summed over all of a stage's builds, failed ones included, divided by its accepted builds. The other figures (requests, doc bytes, the four token kinds) are reported beside it, never combined. A stage beats the previous one when the primary measure falls by more than the A-vs-A spread on both briefs and the discovered-capability count does not fall. Otherwise the result is inconclusive, and the plan records it as such. Two runs per cell can show only large, consistent effects.
- **R1 (what earns a place in the core).** A rule or index line enters the core when its absence caused a wrong or less capable sketch in a stage-B–D build, found by reading the sketch (doc-failure and unused-read counts only point at which builds to read). A topic read in every stage-D build of both briefs is a candidate to move its most-used lines into the core. The core stays under 12,000 characters: a line goes out when one comes in.
- **R2 (signature-evident rules).** A rule the API signature or types already make clear (for example `circle(x, y, r)`) stays out of the core unless a stage-B–D build gets it wrong. Stage B starts without the radius rule. The report says how many builds drew a circle or ellipse at all, so "never wrong" is not read from builds that never had the chance.
- **R3 (topics).** A topic read in none of the 8 stage-D/E builds, never named in a miss, and needed by neither brief merges into its nearest neighbour; a topic that neither brief exercises is left alone (no evidence either way). Two topics read together in at least 3 of 4 reads are a merge candidate, checked by hand, since two fixed briefs share tasks. A topic with a doc failure in 2 or more builds gets a docs issue naming the missing fact. A section over 4,000 bytes with unused reads in at least half its reads gets a removal run: move it to an `extras` topic and run 2 builds of the brief that read it. Run it only with a brief that exercises the section. Keep it out of its topic when the gate holds and no build misses it or reads its source.
- **R4 (bypass).** Applies to stages C and D, whose wording tells the agent not to read TEA.md or BRUSHES.md whole. If 2 or more builds in such a stage do, the result table keeps those builds as recorded. A reworded variant (C′ or D′) may then run as a new stage, reported beside the original, not in place of it.
- **R5 (command or not).** Build the `docs` command only after stage C's results. If stage-C builds show no section hunting (no repeated `grep`/`sed -n` over TEA.md or BRUSHES.md after reading START.md, and no source reads for facts the reference holds), stage D cannot win on access cost; the plan records that, and D runs only to test the why log, if the boxholder still wants it. If D runs and is within the A-vs-A spread of C on the primary measure, ship stage C and drop the command.

**Done when.** Stages A–D are run and analysed, the decision is recorded in this plan with the per-stage table, the rollout chunks for the winning stage pass their unit tests, and the twelve `dev-cl-*` audits answer right. Stage E is recorded when the diagnostics plan lands.

**No data migration.** Docs and code only.
