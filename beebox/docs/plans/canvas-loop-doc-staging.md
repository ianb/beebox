---
title: "canvas-loop docs in stages: a facts base, a small core, then topic files"
status: active
workstream: canvas-brushes
issues:
  - ../../../issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md
---
# canvas-loop docs in stages: a facts base, a small core, then topic files

Agents that write canvas-loop sketches read far more library text than agents that use D3, p5.js or PixiJS. This plan moves the knowledge in `canvas-loop/TEA.md` and `canvas-loop/BRUSHES.md` into a structured base of facts. Each fact has a tier, a reason and evidence. An agent produces the docs from the base: a small core file that every sketch agent reads, an index of features inside it, and one small file per topic. Stages add one tier at a time and run against fixed briefs. After each stage the base's evidence and tiers are updated from what the builds show.

**State (2026-11-22):** implemented, all tracks and the rollout; stage R not run (boxholder). Finish moves this plan to `implemented-plans/`.

**Issues addressed:** [canvas-loop-agent-token-overhead](../../../issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md). Searched `issues/` for "TEA.md", "token", "entry point", "docs index" and "canvas-loop docs". Related, not resolved here: [canvas-loop-control-tab-order](../../../issues/docs-and-chores/2026-11-22-canvas-loop-control-tab-order.md) (a docs gap: the base gets an entry for it, nothing more). The sibling plan `beebox/docs/implemented-plans/canvas-loop-dev-diagnostics.md` owns the dev-run warnings, the end-of-run idle summary, the keydown one-per-press doc rule (its track 3 at commit `4f582c267`: "`keydown`: document the existing one-per-press rule; no new field", `canvas-loop-dev-diagnostics.md:50`), the voice-drop warning, the lint change and the six idle gallery examples. That plan is being revised so that idle and static warnings are advisory: they print, and `cli run` does not fail on them. Stage E depends on it.

## Design

No design section: the readers are agents that write sketches, not people using the box. Nothing a person sees in the box changes until the box-docs chunk, and that chunk changes only the text a box agent reads.

## Smallest fix and budget

**Smallest fix.** Seed the base with the core and index facts only (about 60 entries), produce `canvas-loop/docs/start.md` from them, and point `canvas-loop/AGENTS.md` at it. TEA.md and BRUSHES.md stay as the full reference. That is stage C, the pilot. It needs no runtime code. It is not the end state: the boxholder chose many files, so the topic files ship. The pilot decides what goes in the start file and when the topic files are built (*Open design questions* 1).

**Tracks.**
1. Measurement script and stage-A rerun (harness only, outside the repo).
2. Facts base, first chunk; production procedure; checks; stages B and C.
3. Facts base, second chunk (all of TEA.md and BRUSHES.md); topic files; stage D.
4. Stage E, after the diagnostics plan lands.
5. Rollout: retire TEA.md and BRUSHES.md, move every reference, box docs, knowledge audits.

**Estimated changed lines (additions plus deletions), repo only:**

| Tracks | Source and tests | Authored docs | Generated output (tracked) |
|---|---|---|---|
| 2 (to stage C) | about 250: checks test (about 200), harness-independent helpers (about 50) | about 700: base first chunk (about 600), `facts/PRODUCE.md` (about 50), `AGENTS.md` (about 10), plan updates | about 150: `docs/start.md` |
| 3 (stage D) | about 100: checks for full coverage | about 3,000: base second chunk (text moved from TEA.md and BRUSHES.md, plus 5 metadata lines per entry) | about 1,700: 23 topic files |
| 5 (rollout) | about 250: runtime messages and their tests (about 30), source comments that cite a section (about 60), box-docs generator (about 80), `view-members.test.ts`, `library.test.ts`, `package-docs.canvas-loop.test.ts`, `figure.test.ts`, `sketch-types.test.ts` (about 80) | about 1,900: delete TEA.md and BRUSHES.md (1,780), links in README.md, RENDERER.md, AGENTS.md, `figure.ts` (about 30), knowledge audits (about 60) | 0 |
| Total | about 600 | about 5,600 | about 1,850 |

All tracked lines together: about 8,050. The "generated" column is Markdown an agent writes from the base, with its own edits and a fidelity pass, so it is reviewed like authored text even though the skill's figure leaves it out. Temporary churn not in the table: the coverage fixtures (copies of TEA.md and BRUSHES.md, about 1,780 lines added in track 3 and deleted in track 5).

Outside the repo, in the harness (`~/src/workstream-exhibits/canvas-brushes/head-to-head/`): the transcript script (about 300 lines), stage brief copies, the music-box brief, and the `REPO` path change. These do not count.

**BIG CHANGE (tracks 3 and 5).** About 6,200 changed lines without generated output, about 8,050 with it. The size comes from moving text: about 1,800 lines leave TEA.md and BRUSHES.md and about 3,000 lines arrive in the base, with metadata. Little of it is new prose. Tracks 1 and 2 are about 950 lines of source and authored docs, about 1,100 with `start.md`, and are not a big change. The boxholder approves tracks 3 and 5 after the stage A and C results, together with the run budget for D and E.

**Spread of changed signatures.** No exported TypeScript signature changes before rollout. At rollout, `generateCanvasLoopDoc` (`beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:43`) and its one caller (`beebox/src/core/docs-gen/package-docs/core.ts:69`) change to ship many files.

**Run budget.** A and C first: 2 briefs × 2 runs × 2 stages = 8 builds. The rest is decided after them (see *Rollout shape*).

## Stated preferences this plan trades against

- Boxholder: "We should break the docs down into more files, not just a map; it's not that easy for an agent to follow toc or something." The plan produces one file per topic. There is no topic map and no topic command. The file names carry the grouping.
- Boxholder: "I think we should maintain a set of information, including information we decide doesn't need to be shared, etc, and ranking, then produce the docs from that. The doc production won't be fully automatic! It will be done by an agent, but using the structured knowledge base." The base is the source of truth; an agent produces the docs by a written procedure; tests check the output.
- Boxholder: diagnostics are advisory, not failing. Stage E records warnings an agent left in place; it does not count them as failures.
- Boxholder: no `repeat` field on `keydown`. The base holds the one-per-press rule as a doc fact.
- Boxholder: "Instead of splitting the documents, we more start with very minimal documents and expand. But then we also have to get the corner cases (more obscure functionality) and the things the model doesn't know it doesn't know." The core starts small; the index tier carries the unknown unknowns.
- Boxholder: "Maybe we grow it in chunks. We don't ultimately lose a lot of the documentation we have, but we learn the shape of it." The base is seeded in two chunks. Every heading and every backticked identifier of TEA.md and BRUSHES.md must reach the base; a test enforces it. Omitted facts stay in the base with their reason.
- Boxholder: "force them to say what they are looking for when opening a document." A file read cannot require an argument. The common brief, in every stage including A, requires a `Looking for: …` line before each doc read or doc search. The script matches each line to the read that follows it and counts a read without one as a protocol miss. See *Ontology*, "Stated need".
- Boxholder, on rules the signature already makes clear (for example `circle` taking a radius): cut candidates. Rule R2 applies this.
- Research ([agent-doc-compression](../../../research/agent-doc-compression/README.md)): skip mechanical token pruning; a passive always-read index works; split by task one level deep; measure from transcripts; judge cost per successful task; keep identifiers verbatim. The plan follows all six.
- Root `AGENTS.md`, "How much to do": this is a **plan** ask. No code is written here.
- Memory "Minimize invented concepts": the base is plain YAML files in the repo, the same primitive as `beebox/src/dev/knowledge-audits.yaml`. No database, no tool beyond a test file. The plan adds three nouns (fact, tier, topic file) and drops the earlier topic map, `docs` command, why log and run id.

## What already exists

- **Where agents are pointed today.** `canvas-loop/AGENTS.md:7`: "Reference, read before writing: TEA.md (sketch contract; `draw`". This is the line the stages change.
- **The two reference files.** `canvas-loop/TEA.md` is 62,346 bytes and 1,145 lines with 31 `##`/`###` headings; `canvas-loop/BRUSHES.md` is 34,021 bytes and 635 lines with 21 (`wc -c`, `wc -l`, `grep -n "^#"`). Together they hold 272 blank-line-separated blocks (`awk 'BEGIN{RS=""}'`) and 814 distinct backticked strings (`grep -o`). The largest section is TEA.md "Pictures" at about 4,600 characters (per-heading `awk` pass).
- **YAML is already a canvas-loop dependency.** `canvas-loop/package.json:78`: `"yaml": "^2.7.0"`. The checks can parse the base without a new package.
- **A YAML list of entries edited by agents.** `beebox/src/dev/knowledge-audits.yaml:9855` starts `- id: dev-cl-contract`; each entry has `id`, fields, and status comments above it. The base copies this shape.
- **Runtime messages that cite a doc section.** `canvas-loop/src/scene/errors.ts:22`: `export const PICTURES = "use v.picture({ key, width, height, deps }, body) and v.place(picture, x, y) (TEA.md, \"Pictures\")";`. Also `errors.ts:26` ("(TEA.md, \"Pictures\"; BRUSHES.md, \"Lighting\")"), `errors.ts:29` ("(BRUSHES.md, \"Paper\")"), `same-drawing/watch.ts:308` ("(TEA.md, Performance)"), `same-drawing/watch.ts:337` ("(TEA.md, Pictures)"), `picture-calls.ts:114` ("(TEA.md, \"Images\")"), `picture-calls.ts:117` ("…; TEA.md, \"Images\")"), `tea-load.ts:157` ("(see canvas-loop/TEA.md)"). A search for `(TEA.md` and `(BRUSHES.md` found 7; `:117` uses `; TEA.md,` and was found by the round-2 review. So the rollout re-scans string literals for `TEA.md` and `BRUSHES.md` in any form, not a fixed list. Two tests quote the `PICTURES` text: `canvas-loop/test/headless/sketch-types.test.ts:80` and `beebox/test/webapp/routes/figure.test.ts:417`.
- **Other references.** `grep -rn "TEA\.md\|BRUSHES\.md" canvas-loop/src canvas-loop/test`: 63 lines, most of them comments such as `canvas-loop/src/exports/random.ts:2`: "// values by sketches (TEA.md, \"Helpers\")." Links in `canvas-loop/README.md:19`, `:21`, `:59`, `:62`, `:149`, `:297`, `canvas-loop/RENDERER.md:4`, `canvas-loop/BRUSHES.md:27` and `:478`. A comment at `bin/deployed-paths.ts:42`: "its TEA.md/BRUSHES.md become box docs."
- **Tests that read the two files.** `canvas-loop/test/docs/view-members.test.ts:27`: ``const documented = new Set([...`${read("TEA.md")}\n${read("BRUSHES.md")}`.matchAll(/\bv\.(\w+)/gu)].map((m) => m[1]));``. It parses `View` members from `src/core/tea.ts` (`interfaceBody`, `memberNames`, `:12-23`). **Reuse** both helpers for the new checks. `canvas-loop/test/core/sound/library.test.ts:47`: `test("TEA.md lists every sample name and instrument", () => {`. `beebox/test/core/docs-gen/package-docs.canvas-loop.test.ts:36`: `void test("every example link in TEA.md, BRUSHES.md and README.md names an example that exists", async (t) => {`.
- **Helper modules list.** `canvas-loop/src/core/helper-modules.ts:8`: `export const HELPERS = ["motion", "random", "geometry", "color", "creature"] as const;`.
- **Key repeat.** `canvas-loop/src/browser/canvas-dom.ts:57`: `if (e.repeat) return;`. TEA.md shows `| { type: "keydown"; key: string }` (`TEA.md:80`) and does not say repeats are dropped (searched TEA.md for "repeat": no hit about keys).
- **Box docs.** `beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:43-44`: `export function generateCanvasLoopDoc(): string {` / `return shipped("TEA.md", "canvas-loop.md");`. Registered at `core.ts:69` with `readWhen: "Writing a canvas-loop figure: the sketch contract, the drawing draw returns, styles, text, scopes, pictures, input, sound."`. `boxLinks` (`canvas-loop-doc.ts:27-33`) rewrites `](./TEA.md` to `](canvas-loop.md`. `shipped` (`:36-41`) reads the built copy in `box-docs/` when the sibling `canvas-loop/` is absent (packed install). `EngineDocEntry` (`core.ts:154-157`) carries `readWhen: string`, "One line for an index: when an agent should open this doc." `engineDocEntries()` feeds the public export too: `beebox/src/scripts/export-box-docs.ts:18`: `docs: entries.map((e) => ({ filename: e.doc.filename, readWhen: e.readWhen, content: e.doc.content })),`.
- **Box figure instructions.** `beebox/src/schemas/figure.ts:206-209`: "The drawing API … is in \`canvas-loop.md\`; brushes, paper, effects, glow, lighting and pictures in \`canvas-loop-brushes.md\` … Worked examples, one per technique, are in \`canvas-loop-examples.md\`."
- **Dev knowledge audits.** `beebox/src/dev/knowledge-audits.yaml:9855-9966`: ten `dev-cl-*` entries, each with `should_read_any` naming TEA.md or BRUSHES.md (for example `:9881`: `should_read_any: ["canvas-loop/TEA.md"]`).
- **The diagnostics inventory.** `research/agent-doc-compression/diagnostics-inventory.md` is a partial base already: a table of rules with source line, "Seen", "Surfaced now" (`:11-72`), a "Docs-only rules" list with **core** marks (`:86-105`), and "Unknown unknowns" (`:107-123`). It is a research doc, so each line is a lead; the seeding step checks each against TEA.md.
- **The harness.** `~/src/workstream-exhibits/canvas-brushes/head-to-head/` (outside the repo). `briefs/common.md:43`: "Read \`REPO/canvas-loop/AGENTS.md\` first; it points to the rest." `briefs/common.md:63` names TEA.md "Dual-export entries" and README.md "Size". `tools/env.ts:5`: `export const REPO = process.env.H2H_REPO ?? join(HOME, "src/beebox-worktrees/canvas-brushes");`, but `tools/build.ts:25` hard-codes the repo path, and `templates/canvas-loop-html/tsconfig.json:7-12` hard-codes it in `typeRoots` and three `paths` aliases.
- **Build transcripts.** The head-to-head build agents' JSONL transcripts are in this workstream's Claude Code session folder, `subagents/agent-*.jsonl`, with a `.meta.json` per agent whose `description` names the build. They hold file contents and stay private, outside the repo.

### What the existing transcripts show

All 21 head-to-head transcripts were recomputed (`scratch/h2h-fix/`; table in `research/canvas-loop-head-to-head/README.md`, "Process"). Requests are distinct model requests; processed tokens are input, cache-write, cache-read and output summed over requests.

| Piece | canvas-loop | Other libraries | canvas-loop ÷ others (requests · processed) |
|---|---|---|---|
| Worksheet | 34 requests · 3.26M | 17–20 · 1.11–1.38M | 1.8 · 2.6 |
| Fourier | 25 · 1.82M | 10–14 · 0.54–0.81M | 2.1 · 2.7 |
| Physics run 1 | 74 · 9.01M | 16–26 · 1.06–1.89M | 3.8 · 6.5 (harness defects) |
| Physics run 2 | 28 · 2.53M | 19 · 1.29M | 1.5 · 2.0 |
| Character | 30 · 2.78M | 20–23 · 1.40–1.58M | 1.4 · 1.9 |
| Dusk | 30 · 3.26M | 24–31 · 2.06–2.68M | 1.1 · 1.4 |

Excluding physics run 1, canvas-loop makes 1.1–2.1× the requests and processes 1.4–2.7× the tokens. Physics run 1 lost rounds to two harness defects (README footnote 1).

Four findings shape the plan:

1. **`cat TEA.md` did not put TEA.md in context.** Claude Code saved any Bash output over about 30,000 characters to a file and showed a 2 KB preview (`<persisted-output> Output too large (58.8KB). Full output saved to: …`). The largest inline Bash result in the 434 subagent transcripts was 29,939 characters; the smallest saved one was 29.3 KB. Five of the seven canvas-loop builds then read the saved full copy (physics runs 1 and 2, fourier, character, dusk). Worksheet run 1 read TEA.md in sections. The HTML worksheet build was not examined. **Consequence:** each produced file stays under 24,000 characters.
2. **Cache reads dominate.** Cache reads are 90–98% of processed tokens, so a doc read early is paid for again on every later request. Requests are the larger lever (research: "Token Reduction Is Not Cost Reduction"). The script reports requests and all four token kinds.
3. **The issue's "turns" were transcript lines, and its "tokens" were final context size.** The script counts distinct requests and sums usage.
4. **The existing runs are not a clean baseline.** They ran before the same-drawing warning landed (`git log -1 9d169f51a`: `2026-11-22 08:56:05 -0600`), and `briefs/common.md:63` names TEA.md sections. Stage A is rerun.

## Prior art (external)

From [agent-doc-compression](../../../research/agent-doc-compression/README.md), not re-surveyed:

- Anthropic skill guide: reference files one level deep, descriptive file names, watch which files are never read and which are read every time ([guide](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)). **Adopted**: topic files one level under `docs/`, named by group; rules R1 and R3.
- Vercel, passive docs index vs skills: 100% vs 79% with an always-loaded index ([blog](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals)). **Adopted** as the index tier (stage C). Their index named files, as stage D's does.
- "Token Reduction Is Not Cost Reduction" ([arXiv 2607.12161](https://arxiv.org/abs/2607.12161)): token cuts raised cost when agents made up the difference with turns. **Adopted** as rule R0.
- ShortenDoc ([paper](https://arxiv.org/html/2410.22793v3)): replacing names lowered pass rates. **Adopted** as the identifier checks: production keeps every identifier verbatim and adds none.
- Research "Split files plus read logging": the files a build read are the usage measure. **Adopted**, with transcripts as the log.
- Mintlify llms.txt benchmark: a link map beat inlining ([benchmark](https://mintlify.com/blog/llms-txt-agent-benchmark)). Evaluated only.

No adopted item copies code, so no ACKNOWLEDGEMENTS.md entry.

## Ontology

- **Facts base** (new). The YAML files in `canvas-loop/facts/`. The source of truth for what the sketch docs say. One file per topic file; the file name is the topic file's name (`facts/draw-pictures.yaml` → `docs/draw-pictures.md`). It is NOT read by sketch agents. It is NOT generated.
- **Fact** (new). One list entry in a facts file: one rule, feature, API shape, pitfall or cost note an agent could get wrong or not know. Seeded at about one entry per paragraph, table or code block of TEA.md or BRUSHES.md; a paragraph is split only when its parts need different tiers. Fields:
  - `id`: kebab-case, unique across the base, stable. Renaming one is a rename in every `needs`.
  - `kind`: `rule`, `feature`, `api`, `pitfall`, `cost`, `taste`.
  - `tier`: `core`, `index`, `topic` or `omit` (below).
  - `why`: required when `tier` is not `topic`. One sentence naming the evidence, for example "stage C: 3 of 4 builds hand-wrote an rng".
  - `needs`: optional list of fact ids this fact assumes.
  - `evidence`: optional list. Each item starts with `seen:`, `not-seen:`, `diagnostic:` or `audit:`, then a short reference (`seen: h2h dusk, own rng`; `diagnostic: same-drawing/watch.ts:337`; `audit: dev-cl-random`; `not-seen: A, C`). No item means no evidence yet.
  - `source`: the TEA.md or BRUSHES.md heading it came from (`TEA.md#pictures`), or `new` for a fact added later. Kept after the files are retired, as provenance.
  - `audience`: optional; `[author]` for a fact that holds only in the dev checkout (a `pnpm` command). Default both sketch author and box agent. Read at the box rollout chunk only.
  - `text`: Markdown. The statement, with any code block. Seeded verbatim.
- **Tier** (new). Where a fact is published. `core`: stated in `docs/start.md`. `index`: its names appear in the start file's index line for its topic, and it is stated in its topic file. `topic`: stated in its topic file only. `omit`: published nowhere; stays in the base with its `why`. It is NOT a score: the four values are the whole scale.
- **Start file** (new). `canvas-loop/docs/start.md`, produced. The one file a sketch agent reads whole before writing. At most 12,000 characters. Holds the loop, the core facts and, from stage C, the index.
- **Index line** (new). One line in the start file per topic file: the names a sketch would call, then the pointer (a TEA.md or BRUSHES.md section in stage C; the topic file from stage D). Names only.
- **Topic file** (new). `canvas-loop/docs/<group>-<name>.md`, produced from one facts file. Read whole. At most 24,000 characters; target under 8,000. The group prefix (`draw-`, `input-`, `sound-`, `brush-`, `effect-`) makes a directory listing read as a table of contents.
- **Production** (new). One pass by an agent that turns the base, at a stage's tier threshold, into the start file and topic files, following `canvas-loop/facts/PRODUCE.md`. It is NOT a generator script: the agent writes the prose. Tests check the result.
- **Fidelity pass** (new). Part of production. A fresh model gets one produced file and the facts assigned to it and lists each fact that is missing or stated differently.
- **Stated need** (new). A line `Looking for: <what>` that the agent writes before each doc read or doc search, as the common brief requires in every stage. Read from the transcript: the line in the assistant text of the same message as the read. A read with no such line is a protocol miss; the build stays in the results. It is NOT enforced by a tool.
- **Stage** (plan-only noun). One doc configuration under test, A–E. Lives as a commit in a stage checkout.
- **Doc failure** (measurement term). In one build: a doc file or section read, then a `src/` read or a grep for the same topic later in the build.
- **Unused read** (measurement term). A topic file read whose identifiers do not appear in the final sketch.
- **Dropped:** topic map, `docs` command, `--why` flag, docs log, miss, run id. File reads are directly observable in transcripts, so a command adds no evidence a read lacks; the stated need takes the place of `--why`.

## Tracks / scope

### Track 1: measurement script and stage-A rerun

- **What.** A TypeScript script in the harness, `tools/doc-use.ts`, that reads build transcripts and reports doc use. Then rerun stage A on a pinned commit with doc-neutral briefs, 2 runs per brief.
- **Why.** The issue's figures were made by hand. The existing runs predate the same-drawing warning and used a brief that names TEA.md sections.
- **Direction.**
  - Input: `agent-*.jsonl` paths, or a session folder plus a `description` filter on `.meta.json`.
  - Per build it reports:
    - requests (distinct `message.id`), tool calls, images;
    - input, cache-write, cache-read and output tokens summed over requests, and the final request's context size;
    - tool-result text bytes by source: brief, start file, each topic file, TEA.md/BRUSHES.md/README.md by section (line ranges from `sed -n a,bp`, `grep -n`, `Read` offsets, mapped onto headings), `src/examples/`, other `src/` by topic file, persisted-output files, other;
    - each doc read or doc search with its `Looking for:` line, or "protocol miss";
    - every `src/` read, listed by path; the driving session classifies the ones that matter for a decision by hand (no source-to-topic table in the pilot);
    - reads of TEA.md or BRUSHES.md whole in stages that tell the agent not to ("bypass").
  - Doc failures and unused reads are judged by hand from these lists, for the builds a decision depends on.
  - Output: one Markdown table per stage plus a JSON file. Paths, counts and stated needs only; no private file content.
  - Harness change: one stage root drives every path. `tools/build.ts:25` takes `REPO` from `H2H_REPO`, as `tools/env.ts:5` already does. `npm run new` writes the build's `tsconfig.json` from the template with `REPO` substituted. The stage brief names the stage root in every command it shows.
  - Stage preflight (fails closed): before a stage's builds, scaffold `builds/preflight/canvas-loop-html` against the stage root and check that the docs the brief names, `cli run`, `tsc` path resolution and the esbuild inputs (esbuild metafile) all resolve inside that root. Record the stage commit with each build. The script flags any canvas-loop path read outside the stage root.
  - Stage brief copies: `briefs/stage/common.md` is `briefs/common.md` with the section names at `:63` removed and one added rule: "Before each read or search of documentation, write a line `Looking for: <what you need>`." Every stage, A included, uses it.
- **Vocabulary lock-ins.** None in the repo.
- **Depends on.**
  - Transcript shape (`type`, `message.id`, `message.usage`, `tool_use`/`tool_result` blocks): verified by the predecessor's prototype and by `scratch/h2h-fix/usage.py` on all 21 transcripts.
  - Persisted-output threshold: verified from all 434 subagent transcripts (finding 1).
  - Stated need is readable: assistant text blocks precede tool calls in the same message. UNVERIFIED for batched calls; where one message holds several reads and one `Looking for:` line, the script assigns the line to all of them and marks the set as batched.
  - Stage checkouts work with the harness: UNVERIFIED until the stage preflight passes.
- **First implementation chunk.** `tools/doc-use.ts`. Run it on the existing canvas-loop and worksheet D3/p5/PixiJS transcripts. Done when its request and processed-token figures match `scratch/h2h-fix/usage.tsv` exactly.

### Track 2: facts base first chunk, production, checks (stages B and C)

- **What.** Seed `canvas-loop/facts/` with the core and index facts. Write `canvas-loop/facts/PRODUCE.md`. Write the checks. Produce `docs/start.md` for stage B (core tier) and stage C (core and index tiers).
- **Why.** Agents read 11–22k tokens of docs per build. The research recommends a passive index; the inventory names the rules no diagnostic can teach.
- **Direction.**
  - **Format.** One YAML file per topic file. The file is a list of facts in reading order (fields in *Ontology*). Example:

    ```yaml
    - id: picture-static-art
      kind: rule
      tier: core
      why: "h2h: 7 of 8 builds rebuilt static art each frame; judges scored them down for it."
      needs: [picture-call]
      evidence: ["seen: h2h 7 of 8", "diagnostic: same-drawing/watch.ts:337"]
      source: TEA.md#pictures
      text: |
        Art that does not change goes in `v.picture({ key, width, height, deps }, body)` …
    ```
  - **First chunk.** Every fact a core or index line needs, and nothing else:
    - core: the inventory's **core** docs-only rules (`diagnostics-inventory.md:90-96`), each checked against its TEA.md line; the loop (exports, `update` returns a new model, `draw` returns the drawing, `*-tea.ts`, `cli run`, `transcript.md`); in a browser `draw` runs only when the model is a new object, a param changed or input arrived (`TEA.md:115-116`); embed with `mountSketch` for HTML prose and reflow (`diagnostics-inventory.md:104`); the stated-need instruction. The radius rule is seeded as `tier: topic` with `why: "signature-evident (R2); held out of core"`.
    - index: one fact per feature group from "Unknown unknowns" (`diagnostics-inventory.md:111-123`), each `HELPERS` module, sound as an optional sketch export (`TEA.md:782-783`: "An optional `sound(model, p)` export returns the sounds the model holds, as voices."), and the keydown one-per-press rule (seen in the physics builds; no field, boxholder). Task-oriented: the names a sketch would reach for, not every `View` member. Full member coverage waits for track 3.
    - Each fact gets the facts file of the topic it will belong to (seed list under Track 3), so the second chunk adds to the same files.
  - **Production procedure** (`canvas-loop/facts/PRODUCE.md`, about 40 lines). The agent:
    1. Takes a threshold: `core`, `index` or `topic`.
    2. Reads every facts file.
    3. Writes `docs/start.md`: the loop, then the core facts in an order that respects `needs`, then (threshold `index` or `topic`) one index line per facts file holding index facts, with its pointer.
    4. Threshold `topic`: writes one `docs/<name>.md` per facts file from its `index` and `topic` facts, in base order, under headings it chooses.
    5. Uses each fact's `text` verbatim where it reads well in place. Where it edits a fact, it keeps every backticked identifier, number, default and bound, and lists the fact id for the fidelity pass. May drop repeats between facts. May not add a fact: a missing fact goes into the base first.
    6. Runs the checks (`node --import tsx --test test/docs/facts.test.ts` from `canvas-loop/`; not `pnpm test`, which also runs the GPU suite) with `FACTS_THRESHOLD` set to the threshold, and fixes failures.
    7. Runs the fidelity pass on every edited fact, one fact at a time: the fact text and the produced passage; the answer is "same", "missing" or "changed: <how>". Fixes each non-"same".
    8. Commits the base and the produced files together. The commit message names the threshold.
  - **Checks** (`canvas-loop/test/docs/facts.test.ts`, node test runner). These are structural checks. They prove shape, sizes and identifier presence; they do not prove a rule's meaning survived, which is the fidelity pass's job. Per threshold:
    - all thresholds: every fact has the required fields; `id` is unique; each `needs` id exists and `needs` has no cycle; `why` is present when `tier` is not `topic`; each `evidence` item starts with one of the four words; `docs/start.md` is at most 12,000 characters;
    - `core`: every core fact's `needs` are core; every core fact's backticked identifiers appear in `start.md`;
    - `index`: as `core`, but a core fact's `needs` may be index; each index line's names (the backticked names of its index facts) appear in `start.md`; each index line's TEA.md or BRUSHES.md section exists (`grep -n "^#"`); every `v.<name>` and `u.<name>` on an index line is a member of `View` or `Util` (parsed as `view-members.test.ts:12-23` does). The member check covers index lines only: prose elsewhere legitimately mentions non-members (`v.size` on a params callback at `TEA.md:1055`, removed calls);
    - `topic`: as `index`, and every topic file is at most 24,000 characters; every index and topic fact's backticked identifiers appear in its topic file; every backticked token in a produced file appears in the base; every `View` member and `HELPERS` entry appears in some fact; every relative link resolves from the produced file's own path to an existing file and heading (topic files, README.md, examples); no produced file names a topic file that does not exist.
  - **Stage B and C commits.** `canvas-loop/AGENTS.md:7-10` changes to: "Before writing a sketch, read docs/start.md whole. Do not read TEA.md or BRUSHES.md whole; read the sections you need." The rest of AGENTS.md is for people changing the renderer and stays. Stage C produces at threshold `index` and is frozen before its builds: its facts and `start.md` are a fixed snapshot (commit on branch `doc-stage-c`). Stage B, if run, is that snapshot with the index lines removed by hand; it is not a new production. Stage D keeps C's core text unchanged.
- **Vocabulary lock-ins.** Directory names `canvas-loop/facts/` and `canvas-loop/docs/`, the field names, the four tier values, the four evidence prefixes, `start.md`.
- **Depends on.**
  - `AGENTS.md` is the agent's first read: `briefs/common.md:43` says so, and every canvas-loop transcript reads it in its second or third tool call (predecessor's count over the 7 transcripts).
  - The inventory's rules: a lead. Each seeded fact quotes its TEA.md or BRUSHES.md text, so seeding re-reads the source.
  - `canvas-loop/docs/` does not exist today (`ls canvas-loop`: no `docs`). Whether `pnpm --dir beebox layout-check` or `doc-check` apply to Markdown and YAML under `canvas-loop/`: UNVERIFIED; run both on the first commit.
- **First implementation chunk.** The first-chunk facts, `PRODUCE.md`, `facts.test.ts`, and a stage-C production. Done when the checks pass and a hand check confirms that each index line's names exist and the named section explains them, for the routes the two briefs need (sound, host params, `/random`, `/motion`, pictures, own shader).

### Track 3: facts base second chunk and topic files (stage D)

- **What.** Seed every remaining block of TEA.md and BRUSHES.md into the base. Produce at threshold `topic`. Stage D's commit points the index lines at topic files and removes TEA.md and BRUSHES.md from the stage checkout.
- **Why.** The boxholder wants many small files that an agent reads whole. Stage D tests them against stage C's index-to-section path.
- **Direction.**
  - Seeding rule: one fact per block, `text` verbatim, `tier: topic`, `source` its heading. Merge a block that TEA.md and BRUSHES.md both state into one fact. Set `tier: omit` only for text that states history (a removed call already reported by `RemovedCallError`) or duplicates another fact, with that reason in `why`.
  - Block reconciliation, the gate for deleting TEA.md and BRUSHES.md. Copies of both files at the stage-C commit are kept as fixtures under `canvas-loop/test/docs/fixtures/` until rollout. A check in `facts.test.ts` splits each fixture into blank-line-separated blocks (272 today) and requires each block, whitespace-normalized, to appear verbatim inside some fact's `text`. Seeding is verbatim, so this is mechanical. A block reworded or merged at seeding is listed by number in that fact's `source` (`TEA.md#pictures/12`), and the check accepts it only with that listing. Also checked: every heading is the `source` of at least one fact; every backticked string of both files appears in some fact's `text`.
  - Seed topic files (sizes from the per-heading `awk` pass; adjusted later through the base):

    | Topic file | Sources | About |
    |---|---|---|
    | `contract.md` | TEA intro, Contract, Frame-N guarantee, Events file, The discipline, Worked example | 7.2k |
    | `draw-basics.md` | Drawing, Mistakes and what you see, Other `View` members | 5.8k |
    | `draw-styles.md` | Styles; BRUSHES Gradients, Colour tips, Transforms | 4.0k |
    | `draw-shapes.md` | Shapes; BRUSHES Shapes, Shape helpers | 3.3k |
    | `draw-text.md` | Text | 4.5k |
    | `draw-layout.md` | Scopes, Layout | 4.3k |
    | `draw-pictures.md` | Pictures; BRUSHES Animation and pictures, Recipes | 9.2k |
    | `draw-images.md` | Images | 4.2k |
    | `input-messages.md` | The `Msg` union, Activity, Engagement verdicts | 3.8k |
    | `input-hits.md` | Names and hits | 2.7k |
    | `input-params.md` | Params reference, Inputs over the canvas | 2.3k |
    | `motion.md` | Motion helpers | 3.8k |
    | `helpers.md` | Helpers | 2.8k |
    | `sound-voices.md` | Sound, Choosing sounds, Voice kinds, Instruments | 3.9k |
    | `sound-samples.md` | Recorded sounds, The rules of voices | 4.4k |
    | `embed-html.md` | Dual-export entries | 2.4k |
    | `perf.md` | Performance; BRUSHES Seeing what you made, Cost warnings, Faint marks | 7.4k |
    | `brush-strokes.md` | BRUSHES intro, Brushes, Colour variation, Smudge and wet paint | 6.2k |
    | `brush-gestures.md` | Gestures, Paper, Determinism | 2.6k |
    | `effects.md` | Groups, blend, erase; Effects | 4.7k |
    | `effect-shader.md` | Your own shader | 1.8k |
    | `effect-glow.md` | Making something glow | 2.3k |
    | `light.md` | Lighting | 2.9k |

    `draw-pictures.md` is over the 8,000 target; production may split it into two files through the base.
  - Stage-D commit (on its stage branch): produce at threshold `topic`; index pointers name topic files; delete TEA.md and BRUSHES.md; rewrite the 8 runtime-message citations to topic file names (for example `(canvas-loop docs, draw-pictures)`), as rollout will. `facts.test.ts` runs at threshold `topic` on the D commit itself; other tests that read the deleted files are not migrated on the stage branch.
  - README.md (running, events, capture; 18,432 bytes) stays hand-written and outside the base. Its links into TEA.md and BRUSHES.md are rewritten in the stage-D commit.
- **Vocabulary lock-ins.** The topic file names.
- **Depends on.**
  - Boxholder approval of the BIG CHANGE and the run budget, after stages A and C.
  - The 30,000-character inline limit: measured (finding 1).
  - Headings are unique within each file: `grep -n "^#" TEA.md BRUSHES.md`; "Shapes" appears in both files, so `source` includes the file name.
- **First implementation chunk.** Seed one facts file (`draw-pictures.yaml`), produce its topic file, and run the checks and the fidelity pass. Done when both pass and a hand read confirms the picture lifetime rule (`TEA.md:469-471`, a new version "is drawn again at every scale it is placed at") survived; then seed the rest.

### Track 4: stage E

- **What.** Stage D's docs on a checkout with the diagnostics plan's runtime commits applied as a pinned diff. No doc change.
- **Why.** Tests whether advisory warnings cut check rounds and doc reads after D, and which core rules a warning can teach instead.
- **Direction.** Apply the diagnostics plan's runtime commits only; leave out its doc, example and lint changes. Warnings are advisory: they print to the terminal and `transcript.md`, and `cli run` exits 0. Record for each build: the warnings each run printed, whether the agent changed the sketch after a warning, and the warnings left at its last run. A warning left in place is recorded, not counted as a failed build. Run 2 builds per brief.
  - E is the diagnostics package as one increment: changed thresholds and reporting of the same-drawing warnings, plus the voice-drop warning. D's docs stay fixed, so where D's text states the old behaviour (for example the 60-redraw window, `TEA.md:1074`: "A run warns after 60 redraws for new models or params", carried into `perf.md`), the mismatch is listed in E's report as part of the comparison.
  - E preflight on the pinned delta over D: one warning-only run (exit 0, warning printed) and one error run (exit 1). Every doc citation in an emitted message must name a topic file that exists on D; a message that cites TEA.md (the sibling plan's voice-drop text may) is rewritten in the pinned delta and noted.
- **Depends on.** The revised diagnostics plan's track list and its exit-code behaviour: being revised now; UNVERIFIED until it lands. Whether its runtime commits apply cleanly without its doc commits: UNVERIFIED.
- **First implementation chunk.** None until the diagnostics plan lands.

### Track 5: rollout

- **What.** Make the produced docs the normal docs for dev and box agents. Retire TEA.md and BRUSHES.md.
- **Direction.**
  - **Dev agents.** `canvas-loop/AGENTS.md` keeps the winning stage's pointer line. TEA.md and BRUSHES.md are deleted; the coverage fixtures from track 3 are deleted with them once the base has passed coverage.
  - **Runtime messages.** The 8 messages (and any others the literal re-scan finds) cite topic names. The same text reaches box authors, so the citation names a topic, not a dev path. Box topic files are named `canvas-loop-<topic>.md`, so "canvas-loop docs, draw-pictures" reads correctly in both places. A test reads each cited topic and checks that a produced file of that name exists. `sketch-types.test.ts:80` and `figure.test.ts:417` change with the `PICTURES` text.
  - **Tests.** `view-members.test.ts:27` reads `docs/*.md`. `library.test.ts:47` reads `docs/sound-samples.md`. `package-docs.canvas-loop.test.ts:36` checks example links in `docs/*.md` and README.md.
  - **Source comments.** The comments that cite "TEA.md, \"Helpers\"" and similar (of the 63 lines) are rewritten to the topic file name.
  - **Box agents.** The generator ships `start.md` as `canvas-loop.md` with `BOX_NOTE`, and each topic file as `canvas-loop-<topic>.md`. `BOX_NOTE` only prepends a caveat; it cannot filter. So production keeps the boundary in the files: facts with `audience: [author]` go only into the start file's run section (which `BOX_NOTE` translates) or into dev-only topic files that the generator does not ship; facts with `audience: [box]` only, if any, likewise. `embed-html.md` (`mountSketch` from `@ianbicking/canvas-loop/browser`, `TEA.md:1034`) is dev-only; the box figure factory receives its runtime through `cl` (`figure.ts:129-130`: `export default (cl, { mount, figure }) =>` / `cl.mountSketch(mount, …)`), which stays in `figure.ts`. A check: no shipped file contains the identifiers of an `[author]`-only fact. `boxLinks` maps `](./<topic>.md` to `](canvas-loop-<topic>.md`. `figure.ts:206-209` and `EXAMPLES_NOTE` (`canvas-loop-doc.ts:53-58`) are updated by hand. A test checks every generated link target and anchor, and that the number of links in each shipped file equals its source's, so a link stripped by the last `boxLinks` rule fails the test. Example links move one level down (`../src/examples/…`); `boxLinks` matches that form. The topic file list is a constant in the generator, so a packed install (no sibling tree, `shipped` at `:36-41`) knows every name. Verified through the release path with the sibling checkout absent. Index rows: *Open design questions* 2.
  - **Knowledge audits.** Keep each `dev-cl-*` entry's answer checks. Point `should_read_any` at the topic file that holds the answer, not at `start.md`. `should_read_any` cannot check read order, whole-file bypass or the stated need, so the two lookup audits are also read by hand. Fix stale expectations (below). Add the new entries. Each audit run adds `audit:` evidence to the facts it tests.
- **Depends on.** `engineDocEntries()` feeds both the box-docs index and the public export (`export-box-docs.ts:18`, quoted above), so 23 more entries add 23 index rows and 23 public docs unless the list is built differently. The public site requires a non-empty `readWhen` per doc (`site/docs-generated.ts:21`, per the round-2 review; UNVERIFIED here), so exported topic files need one even if the box index leaves them out.
- **First implementation chunk.** After the stage decision.

### The feedback loop (all stages)

- **Who.** The driving session that runs the stage: it holds the transcripts, the script output and the scorecards.
- **During the comparison (A to D).** Evidence only. After each stage, the session adds `evidence` items to the facts the stage touched: `seen:` for a mistake or a discovery, `not-seen:` for a fact a brief exercised with no mistake, `diagnostic:` when a warning fired and the agent acted on it. Evidence edits do not change produced docs, and nothing is re-produced. The C snapshot stays frozen, so B, C and D compare the treatments the plan names.
- **After the comparison: the tier follow-up.** One named round, "Facts: tier follow-up after A–D". The session applies R1–R3: each tier change rewrites `why` with the stages and evidence. Then it re-produces the docs. The next batch of builds (E, or a confirmation batch) runs on that production and is labelled as carrying those changes.
- **How it is recorded.** Evidence: one commit per stage, "Facts: stage <X> evidence". Tiers: the follow-up commit. The old `why` is in git history (`git log -p canvas-loop/facts/`). No separate history field.
- **Omit.** A fact moves to `omit` only with removal-run evidence (R3) or as a history or duplicate fact at seeding. It stays in the base.

## Could this be simpler?

- **Hand-split TEA.md into files, no base.** Research trial 1. Less text to write. It has no place to record "decided not to share, because", no tiers, no evidence, and the core and index would be hand-kept copies of the split files. The boxholder chose the base. Rejected.
- **A generator script in place of an agent.** Concatenating fact texts per file is mechanical and exact. The boxholder said production is done by an agent. The checks give the agent's output the same guarantees a script would give for identifiers and coverage; only facts with no identifier depend on the fidelity pass.
- **One file per fact (card-style frontmatter).** About 300 files; production of one topic would open dozens of files. One YAML file per topic needs one read per topic. Rejected.
- **Fact ids as HTML comments in the produced docs,** so a check can prove every fact appears. Every agent read pays for them (about 10 tokens per fact). Rejected; identifier checks plus the fidelity pass instead.
- **Keep the `docs` command for its `--why` log.** A file read is already in the transcript. The command adds a non-file path the boxholder retired, a GPU-lock workaround, and a log that duplicates the transcript. Rejected; the stated need keeps the boxholder's ask without it.
- **Stage C only.** Still a possible outcome (R5). It leaves TEA.md and BRUSHES.md as hand-written sources beside the base, which the base was meant to replace.

## Subplans

None. The briefs are part of track 1's harness work, outside the repo.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A TEA.md or BRUSHES.md heading or identifier never reaches the base | Planned: coverage checks (track 3) | Test fails | Clear |
| Production drops a fact that has identifiers | Planned: per-tier identifier check | Test fails | Clear |
| Production drops or changes a rule whose identifiers appear elsewhere in the file (for example the picture lifetime rule keeps `v.picture` and `draw` elsewhere) | Fidelity pass on every edited fact; verbatim use where possible | Agent fixes the file | Silent if the pass misses it |
| Seeding loses a block of TEA.md or BRUSHES.md | Planned: block reconciliation against pinned fixtures | Test fails; deletion is gated on it | Clear |
| Production invents an identifier | Planned: produced tokens must appear in the base; `v.`/`u.` members checked | Test fails | Clear |
| A produced file grows over 24,000 characters and arrives as a 2 KB preview | Planned: size check | Test fails | Clear |
| A core fact needs a fact the core does not state or index | Planned: `needs` tier check | Test fails | Clear |
| Someone edits a produced doc by hand and the base drifts | None | `PRODUCE.md` and a header line in each produced file: "Produced from canvas-loop/facts/; edit the base." | Silent until the next production overwrites the edit |
| An index line names a call that does not exist (an early draft named `u.sound`) | Planned: `v.`/`u.` member check | Test fails | Clear |
| An agent skips the stated need | Script reports a protocol miss per read | None; measured only | Visible in measurement |
| Agent ignores `start.md` and reads TEA.md whole (stages B, C) | Script counts bypass reads | Rule R4 | Visible in measurement only |
| Agent reads a topic file and gets nothing from it | Script lists reads and source reads; doc failures and unused reads judged by hand | None | Partly silent (below) |
| A stage checkout builds against the wrong canvas-loop source | Stage preflight | One stage root; commit recorded per build | Clear |
| A build passes the checklist with hand-written helpers in place of the library's | Scorecard capability columns | Counted as not discovered | Clear in the scorecard |
| A fact moved out of the core is then broken in builds | Judge or code reading only | Rule R1 restores it | Silent until a build is read |
| A runtime message cites a topic that was renamed | Planned: rollout message test | Test fails | Clear |

> **Critical gap:** a topic read that changed nothing. The proxies see a read followed by a source read, and a read whose names never reach the sketch. They do not see a read that confirmed a plan, or one that misled the agent into a valid but worse sketch. Accepted: no fact moves to `omit` on this signal alone; it needs a removal run (R3).

> **Critical gap:** a rule lost or changed in production. The identifier checks prove names, not meaning. Mitigated: seeding is verbatim and reconciled block by block; production uses fact text verbatim where it can and sends every edited fact through the fidelity pass; the first stage-D builds are read by hand for the core rules.

## Agent-flow / user-flow edge cases

**Walk 1: a stage-D build agent, way in.**
1. The driving session starts a subagent with the stage brief: build directory, stage checkout path as `REPO`, `briefs/stage/common.md`.
2. The agent reads `REPO/canvas-loop/AGENTS.md`. The changed line points to `docs/start.md`.
3. The agent reads `start.md` (under 12,000 characters, inline).
4. It needs sound. The index line reads `sound: export sound(model, p) returning voices (pluck, noise, tone), instruments, u.scaleNote, recorded sounds → docs/sound-voices.md, docs/sound-samples.md`. It writes "Looking for: how to play a note from a scale on each key" and reads `docs/sound-voices.md` whole.
5. It writes the sketch, runs `cli run`, reads `transcript.md` and frames.
6. It runs the acceptance check and writes `REPORT.md`.

**Way out.** The script reads the transcript: the read, its stated need and the file size are there. Nothing is written into the stage checkout. The checkout is removed with `git worktree remove` after the stage.

**Walk 2: the driving session after stage C, way in and out.** It runs `tools/doc-use.ts` and fills the scorecards. Dusk-like hand-written rng appears in 3 of 4 builds while `/random` is index tier. R1 does not apply (index already pushes it); the session adds `seen:` evidence to `random-helpers` and leaves the tier. A build broke the redraw rule although it is core: the session adds evidence and files nothing (core is the highest tier); the report lists it for reading. It commits "Facts: stage C evidence". Nothing is re-produced; stage D's start file is C's frozen text with its pointers changed to topic files.

**Walk 3: a maintainer adds a `View` call after rollout.** They add `v.foo` to `tea.ts`. `view-members.test.ts` fails: no produced doc names `v.foo`. They add a fact to the right facts file with `tier: topic`, and add `v.foo` to the group's index fact. They run production for that file and the start file. The checks pass. Way out: removing the call fails the member check until its facts are removed or set to `omit` with a reason.

**Walk 4: a box agent after rollout.** `bbx docs refresh` regenerates `canvas-loop.md` (the start file) and `canvas-loop-<topic>.md`. `figure.ts` points at `canvas-loop.md`. The agent reads it, then the topic file the index names. Way out: the next refresh rewrites the files.

**Checklist.**
- Wrong tag / wrong field: a fact in the wrong facts file lands in the wrong topic file. ADDRESSED: index lines name calls, so a missing call shows in the member check; the fidelity pass reads each file against its facts.
- Stale ref: a runtime message names a renamed topic. ADDRESSED in rollout: the message test.
- Two agents touching the same card: two productions at once rewrite the same produced files. ADDRESSED: production commits base and docs together; only the driving session produces during the experiment.
- Hand-edit drift: someone edits `docs/*.md` directly. ADDRESSED as a known silent failure (table above); the header line says where to edit.
- Fabricated free-form value: `why` and `evidence` are free text after a prefix. ADDRESSED: the prefix is checked; the text is read by people.
- Validation error UX: a check failure names the fact id and the file.
- Partial migration / transition state: from track 2 to rollout, main keeps TEA.md and BRUSHES.md as the hand-written source of topic text, and the base holds only core and index facts. ADDRESSED: track 3's coverage checks run before TEA.md and BRUSHES.md are deleted; until then nothing is lost.
- Stored state that never clears: the base keeps `omit` facts on purpose. Nothing else is stored; the docs log is dropped.

## NOT in scope

- Rewriting fact text into a terser style. Seeding is verbatim; a terser rewrite (research trial 2) waits until the stage results show which files are read.
- The diagnostics themselves: owned by `canvas-loop-dev-diagnostics.md`.
- A `repeat` field on `keydown` (boxholder: no).
- README.md in the base. It serves running, not writing, and is read in small amounts today. A later chunk.
- Logging what box agents read.
- New judging methods. Quality is judged only for large gaps.
- Runs of D3, p5.js or PixiJS. The existing runs stay the reference.

## Open design questions

1. **What ships if D passes the gate but costs more than C (boxholder decision).** The boxholder chose many files, so the multi-file end state is settled and the pilot sets its content and timing. C is not a rollout target: it leaves TEA.md and BRUSHES.md as hand-written sources. If D fails the gate, the topic files are reworked through the base and D reruns. If D passes but processes clearly more tokens than C on both briefs, the plan stops and asks: ship D anyway, or rework the topic files first. Lean: rework once (the start file and index first), then ship. **Settled by the results:** D passes the gate and is not clearly worse than C on either brief, so it ships (*Results (A–E)*, R5).
2. **Box index rows (boxholder decision).** **Settled at rollout as leaned** (implementation notes, step 9). 23 topic files as box docs add 23 rows to the always-read box index and 23 public docs. Lean: one `readWhen` row for `canvas-loop.md`; topic files generated, named from its index, and left out of the index. That needs `engineDocEntries()` (or the index writer) to select which entries get index rows, and a choice on whether the public export includes the topic files (lean: include, each with a `readWhen` for the site).
3. **Run budget beyond A and C (boxholder decision).** Settled: 9 more builds approved and run (D 4, E 4, a third C music box). 17 of the 24-build cap used; stage R (2 removal-run builds) is written and not run.
4. **A third run per cell.** Lean: only when the two runs of a cell disagree in direction against the previous stage. Used once (C music box 3).
5. **Names.** `canvas-loop/facts/`, `canvas-loop/docs/`, `start.md`. Lean: keep.

## Knowledge audits

New agent-facing concepts: the start file, topic files, the stated need. Entries for `beebox/src/dev/knowledge-audits.yaml` (surface `dev`):

- `dev-cl-docs-start`: "You're about to write a canvas-loop sketch. What do you read first, and where are the details on sound?" `knows_directly`. Correct: names `docs/start.md` and the sound topic file (stage D shape) or TEA.md "Sound" (stage C shape). Fails if it reads TEA.md whole.
- `dev-cl-docs-unknown`: "A canvas-loop sketch needs a seeded random scatter and an eased transition. Which helpers exist, and where are they documented?" `knows_directly`. Correct: `/random` (`rng`, `hash`) and `/motion` (`smoothstep`, `spring`), found from the index. Fails if it writes its own generator.
- Existing entries (`knowledge-audits.yaml:9855-9966`): point `should_read_any` at the topic file that holds each answer. Fix stale expectations: `dev-cl-contract` expects "TEA.md" in the answer (`:9861`: `correct_contains: ["TEA.md"]`), `dev-cl-images` says "JPEG not yet" while TEA.md lists JPEG, and `dev-cl-perf-turning-picture` (`:9944`) expects "placing it at a new one every frame draws it again every frame" while `BRUSHES.md:490-494` says a turning picture "is drawn once per step and then only turned and resampled". Run all twelve before landing: `pnpm knowledge-audit run --dev --filter dev-cl-`.
- Box surface: after the box-docs chunk, one `knows_directly` box audit that a figure-writing box agent reads `canvas-loop.md` first and then the topic file its index names.

## What will hold this after it ships

- **Unit tests** (`canvas-loop/test/docs/`, cheap): base shape, `needs`, sizes, identifier checks, member checks, links, runtime-message topics. They catch drift when `tea.ts` or the base changes.
- **The production procedure** (`facts/PRODUCE.md`): the one way produced docs change.
- **Knowledge audits** (real model, minutes each): agents find `start.md` and the right topic file. Run when the base changes a tier.
- **The measurement script** (harness, outside the repo): reused for any later docs change.
- No new test tier.

## Implementation order

1. Track 1: harness `REPO` change; `briefs/stage/`; `tools/doc-use.ts`; check against `scratch/h2h-fix/usage.tsv`. (Harness only.)
2. The music-box brief and its interaction script. (Harness only.)
3. Stage A: a stage checkout at the current commit, 2 builds × 2 briefs.
4. Track 2: first-chunk facts, `PRODUCE.md`, `facts.test.ts`; stage-C production on a branch `doc-stage-c`; checkout; 4 builds.
5. Analyse A and C; evidence commit. Report to the boxholder with the BIG CHANGE estimate and the run budget for B, D and E.
6. If approved: stage B (the C snapshot without its index) only if C's effect needs attributing between core and index; track 3 seeding and stage D; 4 builds each. Then the tier follow-up.
7. Analysis and decision (R0–R5); removal runs if R3 triggers; record results in this plan.
8. Stage E after the diagnostics plan lands; 4 builds.
9. Rollout chunks: pointer and docs; runtime messages and tests; source comments; box docs; knowledge audits.

Before the first commit under `canvas-loop/facts/` and `canvas-loop/docs/`: run `pnpm --dir beebox layout-check` and `pnpm --dir beebox doc-check`.

Stage checkouts: `git worktree add --detach <H2H>/doc-staging/checkouts/<stage> <commit>`, then `pnpm install --offline` there. They live outside `~/src/beebox-worktrees/`, so the managed-worktree tools ignore them. They are removed with `git worktree remove` after the stage's builds. Stage branches are local and are not merged.

## Implementation notes

Steps 1–4 up to the builds (2026-11-22). Where reality differed from the plan:

- **Stage checkouts and the harness** (was UNVERIFIED): both preflights pass (`tools/stage-preflight.ts`; A at `5025fb690`, C at `doc-stage-c` = `0feafaf4c`). `npm run new` takes the stage root from `H2H_REPO` and writes it into the build's `h2h.json` and `tsconfig.json`; `tools/build.ts` reads it from `h2h.json` and takes `--metafile`. `bin/browse` cannot run from a stage checkout: it picks its browser profile from a `beebox-worktrees/` path and would share the main checkout's. Builders run it from the dev worktree, as `tools/measure.ts` already does.
- **Stage brief**: `briefs/stage/common.md` keeps only the canvas-loop-html system (both briefs use it) and says sound may come from canvas-loop or Web Audio.
- **Index facts** are short name lists with a `source` heading, not verbatim blocks; their blocks arrive in the second chunk.
- **The 12,000-character limit** moved four planned core facts: `the-loop` to topic (`canvas-loop/AGENTS.md` "The loop" states it just before), `mount-sketch` into the `embed-html` index line, the discipline list to topic (TEA.md:39-44 is core in its place), and `node-per-frame` to topic. `docs/start.md` is 11,999 characters, with no headroom.
- **`keydown-one-per-press` is core**, not index: TEA.md at `5025fb690` does not state it, so an index line would leave it stated nowhere in stage C.
- **Fidelity pass** ran on all 48 core and index facts (one edited fact): 48 same.
- **`facts.test.ts`** reads the threshold from `start.md`'s header line; `FACTS_THRESHOLD` must match it. The topic-threshold checks are not written: at threshold `topic` the test fails until track 3. The `View` parser moved to `test/docs/tea-members.ts`, shared with `view-members.test.ts`.
- **`layout-check` and `doc-check`** (was UNVERIFIED) both pass with `canvas-loop/facts/` and `docs/` present.
- **Batched stated needs** (was UNVERIFIED): seen in 7 of 8 builds. One `Looking for:` line covered every read in its message; the script assigns it to each and marks them batched.

Steps 6 and 8 up to the builds (2026-11-22; D, E, the third C music-box run). Where reality differed from the plan:

- **Harness fixes.** `measure.ts` `findNode` queries by role and matches the name case-insensitively. Rerun on `builds/c/musicbox-run{1,2}`: both pass (7 audio starts each; `ACCEPT-RERUN.md`). `doc-use.ts` reads `awk '/a/,/b/'` ranges and the `/re/{f=1} … f` flag form as sections. A results unchanged; C totals unchanged, the C music box 1 bypass flag is gone and its section split is right. The 21 head-to-head transcripts still match `scratch/h2h-fix/usage.tsv`.
- **Seeding** was a script (`scratch/doc-staging/seed2/`): 193 seeded facts, verbatim, in reading order; existing entries kept byte for byte. Ids and kinds are generated from the heading and the first identifier. No block was set `omit`: the `RemovedCallError` lines are in the "Mistakes" table, which is current advice. Six blocks partly stated by core facts are split at their list items, and the remainder lists the block number (`TEA.md#pictures/73`). 272 blocks, 54 heading-only.
- **Fixtures** are `test/docs/fixtures/{TEA,BRUSHES}.md.txt`: with a `.md` name, doc-check would read their relative links. `source` headings are checked against them.
- **Held facts.** The four pilot gaps (`clip-shape-arg`, `motion-signatures`, `embed-key-focus`, `root-type-exports`) are `tier: omit` with a `why` starting "held for the D comparison:"; a check keeps them `omit`. The tier follow-up published them (*Results (A–E)*, "Tier follow-up").
- **Checks.** `facts-coverage.test.ts` holds the block, heading and identifier coverage and the `View`-member and `HELPERS` checks; it runs at every threshold. Backticks are paired per paragraph, and a double-backtick span may hold single backticks.
- **Production** by three agents, demand-ordered files first. Five facts edited (a "below" or a prose TEA.md/BRUSHES.md mention became a topic-file link). Fidelity pass per whole file by a model that did not produce it: 224 facts, all same. Topic files total 95,620 characters; the largest, `draw-pictures.md`, is 8,028, just over the 8,000 target, and is not split. `input-hits` has no index facts, so it has no index line, as in C.
- **Produced docs live only on `doc-stage-d`.** The worktree branch carries the base and checks; its `start.md` stays at threshold `index`.
- **Stage-D commit extras.** doc-check builds the box docs from TEA.md, so on the stage branch `canvas-loop-doc.ts` reads the fixtures; `ACKNOWLEDGEMENTS.md`, `RENDERER.md` and `AGENTS.md` point at `docs/`. The `AGENTS.md` line now reads "read docs/start.md whole; its index names the topic file in docs/ for each feature".
- **Stage E** takes the runtime files of the diagnostics commits at `447b5c735` (no other commit touched them since `5025fb690`); a three-way apply of the five commits conflicted on the `same-drawing.ts` rename. The voice-drop warning cited "TEA.md, Sound": now `sound-samples`, where the budget rule is. E preflight: warning-only run exit 0, error run exit 1, every emitted citation names a topic file (harness `doc-staging/preflight/e-checks/RESULT.md`).
- **For the tier follow-up** (producers' notes): `shapes-line` names "Faint marks" without a pointer; `choosing-sounds-*` and `voice-kinds-sample` say sample names are "below", now in `sound-samples.md`; `gestures-wobble` starts with a line that continues the pressure bullet.
- **Rollout:** main's TEA.md and BRUSHES.md changed after `5025fb690` (the diagnostics plan's doc edits). The base is pinned to `5025fb690`, so rollout reconciles those edits into the base before the files are deleted.
- **Size** (worktree branch, before rollout): 1,317 lines of fact text moved verbatim from TEA.md and BRUSHES.md, and 1,780 lines of fixture copies (removed at rollout). New: 993 lines of fact metadata, 34 lines of held-fact text, about 250 lines of checks (about 90 more moved from `facts.test.ts`). Stage branches only: 1,781 lines of topic files; E's runtime delta is +602/−137.

Step 9, rollout (2026-11-22). Boxholder: retire TEA.md and BRUSHES.md and ship D's shape; skip the R3 removal runs; teach a little perf in `start.md` and make every index line say what its file holds, pictures included. Where reality differed from the plan:

- **Main's edits** since `5025fb690` were all in TEA.md (keydown one per press, sound timing on the click's frame, the voice-drop warning, 10/30-redraw `cli run` thresholds, `configs.recommended`). Folded into the base, coverage re-run against the current files and passed (`10381688e`), then the fixtures were deleted. BRUSHES.md "Cost warnings" still gave only the development page's 60-redraw and 400-node thresholds; the base now gives `RUN_LIMITS` too.
- **Perf and pictures in `start.md`.** `performance-draw` is split: `perf-static-picture` and `perf-clip-simple` are core, beside `perf-idle-same-model`, under a Performance section. Each index line is `<what the file holds>. Names: <index facts> → <file>`; perf and draw-pictures say when to open them. `root-type-exports` is index on the contract line. `input-hits` gets an index fact (review), so every topic file has a line.
- **The start-file cap is 15,000 characters**, raised from 12,000. To make room, `text-box-left-edge` moved to topic (draw-text.md was read by 8 of 8 D and E builds); the descriptions and the perf section still need about 3,000 characters more than D's `start.md`. `start.md` is 14,998. Claude Code's inline limit is about 30,000, so the margin stays twice the file.
- **Base fixes beyond the plan:** `time-in-seconds` said to store `t` on every tick, against `perf-idle-same-model` (review); orbit declares every param kind but `text`.
- **Box docs.** `canvas-loop.md` is the start file and the only canvas-loop row in the box-docs index; 22 topic files ship as `canvas-loop-<topic>.md` and go to the public export with their index line's description as `readWhen` (*Open design questions* 2, as leaned). `embed-html` is dev-only, as planned: the box copy of the start file drops its index line. No `[author]` filter: the one `[author]` fact (`the-loop`) is in `contract.md`, whose box note translates its commands as TEA.md's did.
- **Citations.** Messages read `(canvas-loop docs, draw-pictures)`; comments and example headers name `docs/<topic>.md`. Three tests matched the old text as an escaped regular expression and were missed by the literal scan; the suite found them.
- **Audits.** 13 `dev-cl-*` (two new) and 20 box `figure` audits, one new; results in `knowledge-audits.yaml`. Box audits ran on a throwaway box: the worktree's test1 has untracked files the runner would clean.
- **Not done:** stage R (boxholder: skip).

## Results (A–E)

Steps 5 and 7, 2026-11-22. Figures from `tools/doc-use.ts` (harness `doc-staging/results/{a,c,d,e}.md` and `{a,c,d,e}-until-accept.md`). **Fair cut**: `--until-first-accept` counts up to and including the first `npm run measure … --accept` call. It removes the C music box 1 and 2 acceptance retries, which timed out while the display slept, and every build's polish and report tail. Doc bytes include `AGENTS.md` and `start.md`. Doc reads are reads and searches of a doc other than `AGENTS.md`. Src calls are tool calls that read or searched `canvas-loop/src` outside `src/examples/`. All 17 builds passed acceptance (C music box 1 and 2 on the rerun after the name-match fix).

| Build | Requests | Processed | Doc bytes | Doc reads | Src calls | Full: requests · processed |
|---|---|---|---|---|---|---|
| A worksheet 1, 2 | 19, 18 | 1.33M, 1.22M | 30.9k, 28.2k | 5, 5 | 2, 1 | 24 · 1.80M, 26 · 1.95M |
| C worksheet 1, 2 | 15, 18 | 0.95M, 1.21M | 24.6k, 29.1k | 5, 6 | 0, 0 | 21 · 1.46M, 23 · 1.67M |
| D worksheet 1, 2 | 18, 10 | 1.23M, 0.57M | 31.9k, 20.7k | 10, 4 | 0, 0 | 28 · 2.22M, 16 · 1.07M |
| E worksheet 1, 2 | 18, 19 | 1.22M, 1.25M | 28.8k, 25.7k | 5, 5 | 2, 4 | 27 · 2.10M, 23 · 1.60M |
| A music box 1, 2 | 27, 28 | 2.36M, 2.68M | 58.9k, 66.6k | 11, 9 | 6, 3 | 33 · 3.11M, 33 · 3.35M |
| C music box 1, 2, 3 | 20, 35, 20 | 1.64M, 3.16M, 1.82M | 48.2k, 55.4k, 49.8k | 8, 10, 10 | 5, 12, 3 | 44 · 4.53M, 48 · 4.82M, 24 · 2.32M |
| D music box 1, 2 | 26, 34 | 2.46M, 2.82M | 48.7k, 41.0k | 14, 16 | 2, 5 | 33 · 3.39M, 38 · 3.29M |
| E music box 1, 2 | 23, 23 | 1.76M, 1.75M | 33.8k, 32.4k | 10, 10 | 4, 11 | 29 · 2.43M, 40 · 3.78M |

Processed tokens per accepted build, mean (range):

| Stage | Worksheet, fair cut | Music box, fair cut | Worksheet, full | Music box, full |
|---|---|---|---|---|
| A | 1.27M (1.22–1.33) | 2.52M (2.36–2.68) | 1.87M | 3.23M |
| C | 1.08M (0.95–1.21) | 2.21M (1.64–3.16) | 1.56M | 3.89M |
| D | 0.90M (0.57–1.23) | 2.64M (2.46–2.82) | 1.64M | 3.34M |
| E | 1.23M (1.22–1.25) | 1.75M (1.75–1.76) | 1.85M | 3.11M |

The A-vs-A difference is 0.11M on the worksheet and 0.32M on the music box. C's three music boxes span 1.52M, and D's two worksheets span 0.66M: two runs per cell is thin, and most differences below are inside the spread between runs of one stage. E music box 2 spent 17 requests and 2.0M after its first passing acceptance on a visual rework and the warnings it raised, so E's music-box figure depends on where the cut falls; on the full figures E is not lower than A or D.

**Scorecards.** Every `REPORT.md` claims all 10 checklist items; acceptance confirms the scripted ones, and stills were spot-checked for D music box 2 and E worksheet 2. Music-box capabilities, read from the sketch source:

| Music box | `u.scaleNote` | instrument | own shader | `v.picture` cabinet | `/random` | `/motion` | HTML params |
|---|---|---|---|---|---|---|---|
| A 1, 2 | yes, yes | kalimba | yes | yes, after the warning | own hash, yes | own ease | yes |
| C 1, 2, 3 | yes, yes, no (hard-coded names) | kalimba | yes | yes | yes | yes, yes, own ease | yes |
| D 1, 2 | yes | kalimba | yes | yes | yes | own ease, `v.ease` | yes |
| E 1, 2 | yes | kalimba | yes | yes | yes | own ease, yes | yes |

Worksheet: `mountSketch` host params in 8 of 8 (template-provided); `v.picture` in 0 of 8; easing from `/motion` in A 2 of 2, C 0, D 0, E 1 of 2. All D and E music boxes used `v.picture` in their first sketch; the rebuilt-nodes warning still fired in all four on other static art (interior, lid faces, plate text).

**Stage E warnings** (D's runtime already had the 60-redraw rebuilt-nodes warning; E lowers it to 30 and adds picture-version and voice-drop warnings):

| Build | Printed | What the agent did | Left at its last headless run |
|---|---|---|---|
| E music box 1 | rebuilt nodes (crank group, plate text), on 2 runs | moved the plate text into the cabinet picture, keyed by the label | not rerun after the fix |
| E music box 2 | after its first acceptance: rebuilt nodes; then picture "lid" with a new version each frame, picture "crank" stale against its deps, 9 nodes not returned (from its own refactor) | moved the interior into a picture, then fixed deps and the dropped nodes over 2 more runs | none |
| E worksheet 1 | rebuilt nodes (labels during the tilt ease) | nothing | 1 |
| E worksheet 2 | no headless run; nothing printed | — | — |

The voice-drop warning never fired. For comparison, both D music boxes hit the 60-redraw warning and moved art into pictures. `start.md` (C's core, kept in D and E) still says a run warns after 60 redraws; no E build noticed the mismatch.

**Topic-file use, D and E (8 builds).** `start.md` was read whole by 8 of 8.

| Topic file | Builds | Main need (`Looking for:`) |
|---|---|---|
| `draw-text` | 8 | `v.text` options: `size`, `font`, weight, `align`, `fit` |
| `draw-layout` | 8 (3 reads, 5 searches) | `v.at` translate, rotate, matrix; `v.clip` |
| `embed-html` | 7 | `mountSketch`, `setParam` for text and number params; key focus |
| `input-params` | 6 | `text` param declaration, `select`, number `step` |
| `draw-shapes` | 5 | `polygon`, `path`, `curve` and gradient signatures |
| `sound-voices` | 5 | note voices, `u.scaleNote`, instruments |
| `effect-shader` | 4 (every music box) | WGSL per-pixel lamp shimmer |
| `draw-styles` | 3 | default stroke, `blend` |
| `draw-basics`, `input-messages`, `helpers`, `motion` | 2 each | `v.ease`/`v.noise`; text params; `rng`; `ease`, `springStep` |
| `effects`, `sound-samples` | 1 each | blur on a group; a `ding` |

Never opened: `contract`, `draw-pictures`, `draw-images`, `input-hits`, `perf`, `brush-strokes`, `brush-gestures`, `effect-glow`, `light`. `draw-pictures` was not opened even by the builds whose warnings cite it; the core picture facts in `start.md` served them. Protocol misses: 17 in 6 builds, most in D music box 1 (7, one batched `cat` of four files).

**Doc failures and the held facts** (by hand, every src call in D and E). The four held facts match the src searches:
- Key focus (`embed-key-focus`): 4 of 4 D and E music boxes read `embed-html.md`, then searched src for `keydown` or focus; C music box 3 too. Every one wrote its own page key listener.
- `v.clip` shape (`clip-shape-arg`): D music box 2 and E music box 2 searched src for `ClipShape` after opening `draw-layout.md`; C music box 3 too; D music box 1 rewrote its first clip argument.
- Motion signatures (`motion-signatures`): E worksheet 2 read `motion.md`, then searched src for `springStep` and `TICKS_PER_SECOND`; E music box 2 for `ease` and `EaseName`.
- Root type exports (`root-type-exports`): E music box 1 (`ColorStop`), music box 2 (`Vec2`, `ColorStop`, `Voice`, `EaseName`; 5 calls) and worksheet 1 (`Vec2`, `Style`). Not a doc failure by definition: none had opened `contract.md`, and no D or E build did.

One gap no fact covered: the shape of gradient `stops`. D music box 1 searched the examples for a `linearGradient` call, and E music box 1 and 2 searched src for the stop type after reading `draw-shapes.md`. Other src calls: `rng` and `noise1` signatures (D music box 1, E music box 1 and 2, C music box 3; only E music box 1 had opened `helpers.md`) and shape signatures in `tea.ts` without opening `draw-shapes.md` (E worksheet 1). The D worksheets made no src call.

**From the pilot (A vs C), still relevant.** Both A music boxes hit the rebuilt-nodes warning and then moved static art into `v.picture`; no C build hit it. No C build read TEA.md "Contract" or "The `Msg` union", and no D or E build opened `contract.md`; 3 of 4 A builds read those sections. The `Looking for:` rule changed stage A as well (no A build read a saved full copy of TEA.md), so A is not the original head-to-head baseline.

### Decision rules

- **R0.** Gate: every build in every stage passes acceptance and meets the checklist. No capability column goes from discovered in every A build to not discovered in a stage; C music box 3 lacks `u.scaleNote` (C 2 of 3). Primary measure, fair cut, against the A-vs-A difference (0.11M, 0.32M):
  - C vs A: worksheet −0.19M, both C runs below both A runs: a large, consistent effect. Music box −0.31M: inconclusive. C does not beat A.
  - D vs A: worksheet −0.37M, but D's runs fall on both sides of A's: inconclusive. Music box +0.12M: inconclusive.
  - D vs C (the R5 comparison): worksheet −0.18M, mixed; music box +0.43M, more than the A-vs-A difference, but both D runs lie inside C's range (1.64–3.16M): mixed. Inconclusive on both briefs.
  - E vs D (single change, the diagnostics): worksheet +0.33M, mixed: inconclusive. Music box −0.89M, both E runs below both D runs: a large, consistent effect on the fair cut, not attributable to the warnings (E music box 2's warnings all came after the cut; E music box 1 acted on one). On the full figures it is −0.24M and mixed.
  - E vs C: worksheet +0.15M with both E runs above both C runs (1.22M vs 1.21M at the closest): by the letter a consistent effect against E, resting on one C run. Music box −0.45M, mixed.
  - **Outcome:** no stage beats another on both briefs. Every whole-approach and single-change comparison is inconclusive on at least one brief.
- **R1.** No fact moves to `core`. No D or E sketch was wrong for lack of a fact; the less capable choice was hand-written easing in 5 of 8 D and E builds, which the `motion` index line already covers (evidence only). Topic files read in every D build: `draw-text`, `draw-layout`, `embed-html`. They are candidates; not moved, because `start.md` is at 11,999 of 12,000 characters and each read is one call, mostly batched with others. `root-type-exports` goes to `index` (below).
- **R2.** All 8 D and E builds drew circles, ellipses or arcs (3 to 22 calls each); none made a radius mistake. `shape-corners-radii` stays `topic` with `not-seen:` evidence.
- **R3.**
  - Never opened and needed by neither brief: `draw-images`, `brush-strokes`, `brush-gestures`, `effect-glow`, `light`, `perf`: left alone. `contract`, `draw-pictures` and `input-hits` were needed, and their core facts in `start.md` served.
  - Merge: no pair of files is read together in 3 of 4 reads; `draw-shapes` with `draw-styles` is 2 of 4. The pilot's merge candidate is not confirmed.
  - Doc failure in 2 or more builds: `embed-html` (4), `draw-layout` (2), `motion` (2) get the held facts; `draw-shapes` (3) gets a new fact, `gradient-stops`.
  - Removal run: `other-view-width` (1,795 characters) was read by 2 builds and unused in 1 (D music box 1; D music box 2 read it for `v.ease` and `v.noise` and used both). By the rule this calls for a removal run. Prompts written, not run: harness `doc-staging/prompts/r-musicbox-{1,2}.md`, stage R in `RUN.md`. The trigger rests on two reads. Every other fact over 1,000 characters that was read was used in more than half its reads.
- **R4.** No bypass read in C's 5 builds. Not triggered.
- **R5.** D passes the gate and is not clearly worse than C: lower on the worksheet, and on the music box its runs sit inside C's range. Open design question 1 does not trigger. **The multi-file shape ships**, after the tier follow-up.
- **E rule.** `picture-static-art`: the warning fired in 3 E builds and the sketch was fixed in 1, so it stays `core`. `picture-versions` and `drawing-returns-nodes`: each broken in one E build (music box 2, during its own picture refactor) and fixed: candidates for `topic` under the rule, to test in a later batch. Lean: keep `drawing-returns-nodes` in core; it is the contract.

### Tier follow-up (applied in `canvas-loop/facts/`)

| Fact | Tier | Reason |
|---|---|---|
| `embed-key-focus` | omit (held) → topic | R3: doc failure in 4 D/E builds; `embed-html.md` is opened by 7 of 8 |
| `clip-shape-arg` | omit (held) → topic | R3: doc failure in 2 D/E builds; `draw-layout.md` is opened by 8 of 8 |
| `motion-signatures` | omit (held) → topic | R3: doc failure in 2 E builds |
| `root-type-exports` | omit (held) → topic now; index at the next production | src searches in 4 builds; `contract.md` opened by none, `start.md` by all. The checks tie index facts to the produced `start.md`, so the move lands with the production. Adds `ColorStop` |
| `gradient-stops` | new, topic | R3: doc failure in 3 D/E builds |

Evidence only, no tier change: `picture-static-art`, `picture-versions`, `drawing-returns-nodes`, `other-view-width`, `motion-index`, `random-helpers`, `sound-notes-index`, `shape-corners-radii`.

### What the rollout (track 5) ships

The stage-D shape, `start.md` plus 23 topic files, on main's runtime, which carries the diagnostics (E). In this order:
1. Reconcile main's TEA.md and BRUSHES.md edits since `5025fb690` into the base (the diagnostics plan's text, including 60 → 30 redraws, which `start.md` states).
2. Produce at threshold `topic` from the follow-up base: the four published gap facts and `gradient-stops` in their topic files; `root-type-exports` moved to `index` on the contract line, with a fact moved down to keep `start.md` under 12,000 characters; the producers' notes under *Implementation notes*.
3. Then the pointer line, runtime messages, tests, source comments, box docs and knowledge audits, as track 5 lists. Stage R can run on the step-2 production, before or after the pointer chunk.

## Rollout shape

**Stages.** Each stage is a production of the base at a tier threshold, plus at most one other change.

| Stage | Produced from the base | Reference the agent is pointed at | Change from the previous stage | Code |
|---|---|---|---|---|
| A | nothing | AGENTS.md → TEA.md, README.md, BRUSHES.md (today) | Rerun on a pinned commit with the doc-neutral brief | current |
| B | `start.md` at `core` | `start.md`; TEA.md and BRUSHES.md by section | The core in front of the full reference (whole approach) | current |
| C | `start.md` at `index` | B, plus index lines naming TEA.md/BRUSHES.md sections | The index | current |
| D | `start.md` and topic files at `topic` | `start.md`; index lines name topic files; TEA.md and BRUSHES.md removed | Reference body: produced topic files in place of the hand-written sections (whole approach) | runtime-message citations only |
| E | as D | as D | Advisory runtime diagnostics from the sibling plan | + diagnostics |

The existing head-to-head runs stay as a reference column, not a stage. Results are labelled single-change (B→C, D→E) or whole-approach (A→B, A→C, C→D).

**Briefs.**
- **Worksheet**, unchanged (`briefs/worksheet.md`), built as canvas-loop-html. It avoids the shared router that `cli page` needs, and it is the setup that met reflow.
- **Music box** (new). A small hand-cranked music box in an HTML page with a canvas-loop figure. It needs less-used features without naming them: notes from a scale on key or click (instruments, `u.scaleNote`), a warm lamp whose light shimmers with a hand-written per-pixel effect (own shader), a wooden cabinet that never changes (picture), a seeded scatter of dust motes (`/random`), an eased lid opening (`/motion`), and a label typed into a field that the figure shows (params from HTML). "Text along a path" was proposed; canvas-loop has no such call (searched TEA.md and BRUSHES.md for "along a path", "textPath", "text on a path": no hit), so it is left out.

**Runs.** A and C first: 8 builds. Then, with approval: B (4, only if needed), D (4), E (4), removal runs (up to 4). Up to 24 builds in all. Third runs (*Open design questions* 4) and a reworded bypass variant (R4) count against the same cap; going over it is a new budget ask.

**Run cost.** From the recomputed figures (excluding physics run 1): 1.8–3.3M tokens processed per canvas-loop build, 90–98% cache reads. A and C: about 15–26M processed. All 24: about 45–80M. Judging: a cross-model judge only for a large gap, about 1–2 calls per stage. Dollar cost is not computed; the script reports the cache split so it can be priced.

**Scorecard per build** (fixed before stage A runs).
- *Required behaviour*: each brief checklist item, met / partly / not met. Audio from the harness's audio-start count. Motion and timing from the acceptance script's latency and the video pass.
- *Discovered capabilities*, one column each, never summed: music box: `u.scaleNote`, an instrument, an own shader, `v.picture` for the cabinet, `/random`, `/motion`, HTML-driven params; worksheet: `v.picture` for static art, `mountSketch` host params (marked "template-provided": `briefs/common.md:63` and the template already show it, so its use is weak evidence of discovery). Read from the sketch source. A hand-written alternative meets the required behaviour and counts as not discovered.
- *Music box notes*: the note sequence and one sound per gesture, checked from the events file's audio-start count plus a code read of the note choice. An instrument playing hard-coded pitches meets the behaviour and does not get the `u.scaleNote` column.
- *Stage E only*: warnings printed, warnings acted on, warnings left at the last run.

**Measurement per build.** From `tools/doc-use.ts`: requests, tool calls, images, the four token figures, doc bytes by file or section, stated needs, source reads by topic, bypass reads, doc failures, unused reads. From the harness: acceptance pass or fail. Completeness: the driving session checks each checklist item against the stills and `REPORT.md`. Quality: no judge unless a build misses a checklist item every stage-A build met, or the stills show an obvious drop.

**Decision rules.**
- **R0 (stage comparison).** Gate first: every build passes acceptance and meets the checklist items the stage-A builds of the same brief met. A stage that fails the gate loses. Primary measure, fixed now: tokens processed summed over all of a stage's builds, failed ones included, divided by its accepted builds. Other figures are reported beside it, never combined. The measure is reported per brief. A stage beats another when it falls by more than the A-vs-A difference on both briefs and no capability column goes from discovered in every A build to not discovered. Two A runs per brief give one observed difference, not a noise estimate: a result that clears it is reported as a large, consistent effect; anything smaller or mixed is inconclusive and recorded as such.
- **R1 (promote to core).** A fact moves to `core` when its absence caused a wrong or less capable sketch in a stage B–E build, found by reading the sketch. A topic file read in every stage-D build of both briefs is a candidate to move its most-used facts to `core` or `index`. The start file stays under 12,000 characters: a fact moves down when one moves up.
- **R2 (signature-evident facts).** A fact the API signature or types make clear (for example `circle(x, y, r)`) stays out of `core` unless a build gets it wrong. The report says how many builds drew a circle or ellipse at all, so `not-seen` is not read from builds that never had the chance.
- **R3 (topic files and omit).** A topic file read in none of the stage D/E builds and needed by neither brief is left alone (no evidence). Two files read together in at least 3 of 4 reads are a merge candidate, checked by hand. A file with a doc failure in 2 or more builds gets a new or reworded fact, through the base. A fact over about 1,000 characters with unused reads in at least half its reads gets a removal run: set it to `omit`, re-produce, and run 2 builds of a brief that exercises it. Keep it `omit` when the gate holds and no build reads its source.
- **R4 (bypass).** In stages B and C, if 2 or more builds read TEA.md or BRUSHES.md whole, the table keeps those builds as recorded. A reworded variant may run as a new stage beside the original.
- **R5 (what ships).** The multi-file shape ships (boxholder). If D passes the gate and is not worse than C beyond the A-vs-A difference, ship it after the tier follow-up. If D fails the gate or costs clearly more, see *Open design questions* 1.
- **E.** If a core rule's warning fired and the agent fixed the sketch in every E build that broke it, the fact gets `diagnostic:` evidence and becomes a candidate to move to `topic`; that move is tested in a later batch, not in E.

**Done when.** Stages A, C and D are run and analysed (B if run), the decision is recorded in this plan with the per-stage table, every block of TEA.md and BRUSHES.md reconciles to a fact, the rollout chunks pass their unit tests, and the twelve `dev-cl-*` audits answer right. Stage E is recorded when the diagnostics plan lands.

**No data migration.** Docs and code only.
