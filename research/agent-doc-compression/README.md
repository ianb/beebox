# Compressing reference docs for coding agents

Snapshot of 2026-11-22. Written to decide how to shrink `canvas-loop/TEA.md` (62 KB, about 15k tokens) and `canvas-loop/BRUSHES.md` (34 KB). Context: [token overhead issue](../../issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md), [head-to-head](../canvas-loop-head-to-head/README.md). Not re-surveyed: [reducing-instruction-file-doc](../../beebox/src/core/docs-gen/package-docs/reducing-instruction-file-doc.ts), [authoring-craft](../claude-elixir-phoenix/authoring-craft.md), [agent-docs plan](../../beebox/docs/plans/agent-docs.md).

Source status: sources marked "opened" were read in full or in part. Sources marked "search snippet" were seen only in search results. Vendor numbers are the vendor's own.

## Summary

- Skip mechanical token-pruning (LLMLingua family, Selective Context, gist tokens). It drops tokens that carry API names and exact rules. Evidence on code docs shows quality loss above about 10% compression. LLMLingua's repo looks dormant.
- Skip repomix `--compress` for TEA.md. It strips function bodies from source code. TEA.md is prose and tables. It could help only for the `src/browser/*` reads.
- Worth trying: a model rewrite of TEA.md into a signature-first, example-first reference, with a hand-checked removal list (what the model already knows about Canvas2D, TypeScript, general animation). Anthropic's skill guide recommends this process: "remove the explanation about what win rate means - Claude already knows that."
- Worth trying: a short always-read index (about 2-3k tokens) with a "for X read section Y" table. Vercel measured 100% vs 79% for a passive index vs a skill that needed a decision. Their index pointed at files and was 8 KB.
- Worth trying: split TEA.md by task, one level deep, with a table of contents on each long file. Anthropic's guide says nested links lead to partial reads (`head -100`).
- Measure by transcripts, not by asking the agent. Claude Code JSONL transcripts show every Read and Bash call. Self-reports of "what was useful" are weak evidence.
- Judge a rewrite by cost per successful task, not by token count. Two 2026 studies found token cuts that raised cost (+6.8%, +1.8%) because agents made up the difference with extra turns. That matches canvas-loop's 61-67 turns vs 34-38.
- No published method gives a proven recipe for tersifying reference docs with an eval. Everything below is assembled from adjacent work.

## 1. Mechanical compression tools

| Tool | What it does | Fit for reference text | Evidence | Status |
|---|---|---|---|---|
| [LLMLingua](https://arxiv.org/abs/2310.05736), [LongLLMLingua](https://arxiv.org/abs/2310.06839), [LLMLingua-2](https://arxiv.org/abs/2403.12968) | A small model scores tokens (perplexity for v1, a distilled BERT token classifier for v2) and deletes low-value ones. Output is a garbled but readable string. | Poor. It can delete a parameter name or a "not". No guarantee that identifiers and signatures survive. LLMLingua-2 is trained on meeting-style prose, not docs. | Authors claim up to 20x with about 1.5 points loss on QA and summarization. For code docs: [ShortenDoc](https://arxiv.org/html/2410.22793v3) (opened) found LLMLingua-2 and Selective Context match the original only to about 10% compression. At 30% on HumanEval, DS-1.3B Pass@1 fell from 63.4% to 42.7% (LLMLingua-2) and 44.5% (Selective Context). Their own method kept 57.9%. A [pre-registered trial](https://arxiv.org/abs/2603.23525) (search snippet) found 50% retention cut cost 27.9% on a multi-agent pipeline, and 20% retention raised it 1.8%. | [microsoft/LLMLingua](https://github.com/microsoft/LLMLingua) (opened): MIT, 6.9k stars, no GitHub releases listed, newest news item December 2024. Looks unmaintained. Unverified. |
| [Selective Context](https://arxiv.org/abs/2310.06201) | Drops lexical units by self-information. | Same problem. | Same ShortenDoc result. | Research code, 2023. Unverified current status. |
| ShortenDoc ([paper](https://arxiv.org/html/2410.22793v3)) | Removes tokens whose removal barely changes model output logits. 25-40% compression. | Targets Python docstrings in single-function prompts. | Pass@1 stays near original at 30% on HumanEval. It drops on BigCodeBench (CodeQwen 13.5% to 10.1%) and other languages. Method names carry information that docs can lose. | Paper only. No known tool. |
| Gist tokens / [500xCompressor](https://arxiv.org/abs/2408.03094) / AutoCompressors | Fine-tuned models squeeze text into a few learned vectors. | Not usable. Needs a custom model and runs inside the model, not as text an API agent can read. | n/a | Research only. From memory, not opened. |
| [repomix](https://repomix.com/guide/code-compress) `--compress` (opened via search) | Tree-sitter keeps signatures and structure, drops bodies. Combine with `--remove-comments`. | Good for code skeletons. Wrong tool for markdown docs. Keeps exact names. | No quality eval found. Docs call it experimental in one language version. | Active project. Unverified release date. |
| [skill-compiler](https://cdn.jsdelivr.net/npm/skill-compiler@0.3.0/README.md) (opened) / Next.js `@next/codemod agents-md` | Turns a framework's docs folder into a pipe-delimited index of file paths in `AGENTS.md`, under 8 KB. The agent reads the real files on demand. | Good model for an index. It compresses the map, not the docs. | Only Vercel's numbers (below). The tool shows no results of its own. | MIT, on npm. Version and maturity not stated. |
| [llms.txt / llms-full.txt](https://www.mintlify.com/blog/scaling-llms-txt) generators | Emit a link map, or all docs in one file. | `llms-full.txt` is the same as `cat TEA.md`. The link form is an index. | [Mintlify benchmark](https://mintlify.com/blog/llms-txt-agent-benchmark) (opened): 2,400 runs, 20 sites, Claude Code and Codex. A link to llms.txt cut dead-URL fetches from 2.23 to 0.11 per task. Inlining the whole file cost more tokens than linking. Accuracy was mid-to-high 90s in every arm. Mintlify sells this feature. | Active. Already covered by `agent-docs.md`. |
| [Context7](https://upstash.com/blog/new-context7) | Pre-indexes library docs, returns reranked snippets for a query. | Retrieval, not compression. Needs a hosted index of your docs. | Upstash claims about 99% fewer input tokens vs web search and 36.8% fewer total tokens. The baseline is web search, not local files. Vendor numbers. | Active. |
| [AgentDiet](https://arxiv.org/abs/2509.23586) (search snippet) | A side model removes useless, redundant and expired content from the agent's trajectory at run time. | Targets tool output in context, not authored docs. | On Trae Agent: 39.9-59.7% fewer input tokens, 21.1-35.9% lower cost, same task success. FSE 2026. | Research code. Unverified. |

Reading: token-level pruners are made for natural-language QA context. Reference docs are the case where every token may be a name or a bound. Structure-aware tools (repomix, index generators) keep names exactly but only fit code or link maps.

## 2. Model-driven rewriting

What exists:

- **[Anthropic skill authoring guide](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)** (opened). Test each paragraph with "does Claude really need this explanation?". Its example cuts a 150-token PDF intro to 50 tokens by dropping what the model knows and keeping a code block. It recommends having one Claude draft the file and another Claude (fresh) use it, then returning the observed failures to the first. It also says "Create evaluations BEFORE writing extensive documentation", with baseline-without-skill runs. It says there is no built-in eval runner.
- **[caveman-compress](https://github.com/JuliusBrussee/caveman)** (search snippet). A skill that rewrites `.md` memory files into terse style with a backup. The project reports about 46% average reduction. No quality eval was found. It sends file text to the model provider. A security scanner flagged a fork. Treat as a prompt to copy, not a tool to run.
- **[Vercel's index](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals)** (opened). Docs index compressed from about 40 KB to 8 KB with the pass rate unchanged at 100%. The compression was dropping content to a path map, not rewording. The eval used Next.js 16 APIs that are not in model training data, with build, lint and test assertions. That is close to canvas-loop's situation: a library the model has never seen.
- **Format.** [He et al.](https://arxiv.org/abs/2411.10541) (search snippet): prompt format (plain, Markdown, YAML, JSON) changes results by up to 40% for GPT-3.5 and less for GPT-4-class models. No format wins everywhere. So "convert prose to tables" must be tested on the target model. It is not a free win.
- **Names carry meaning.** ShortenDoc: replacing method names with a generic name lowered Pass@1. Keep identifiers verbatim, and let the identifier replace a sentence that restates it.

Not found: a controlled study that rewrites docs tersely and measures agent task success. The two nearest are Vercel's (compression by dropping content) and the AGENTS.md studies below.

Evaluation methods in use:

- Task success with automated assertions (Vercel: build, lint, behavior tests; 3-4 configurations, retries).
- Held-out question sets about the docs (not seen published for agent docs; common in the compression papers as QA accuracy).
- Cost per successful task (Weinberger and Hozez, below).
- A fresh-agent test of the rewritten doc on tasks that needed the old one (Anthropic's "Claude B").

Cautions from adjacent evidence:

- [Gloaguen et al.](https://arxiv.org/abs/2602.11988) (search snippet), 2026: repository context files tended to lower task success and raised cost over 20%. LLM-generated files hurt more than human-written ones. Their advice: list minimal requirements. This concerns repo-wide files for existing code, not API references, so it is weak evidence for TEA.md. It does argue against padding.
- [AGENTS.md efficiency study](https://arxiv.org/html/2601.20404v2) (opened): with a root AGENTS.md, Codex used 20% fewer output tokens and 28% less median time on 124 small PRs. Correctness was not measured. Ten repos, one model.
- [Token Reduction Is Not Cost Reduction](https://arxiv.org/abs/2607.12161) (opened): compressing tool output by 38% raised Claude Code cost 6.8%. Token cuts correlated weakly with cost (r = 0.15). Prompt-cache traffic dominates input cost. Compression added retrieval, testing and turns. On a SWE-bench Go subset, aggressive compression also lowered patch success. A doc read once early gets cached, so cutting it saves less than its raw token count suggests. Turns are the larger lever.

## 3. Vendor and tool-maker guidance

- **Anthropic, [context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)** (search snippet): context is finite with diminishing returns; use the smallest set of high-signal tokens; load just in time; tools should return token-efficient output.
- **Anthropic, [skills best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)** (opened): `SKILL.md` body under 500 lines. Reference files one level deep from `SKILL.md`. A table of contents at the top of any reference file over 100 lines, because Claude may preview with `head`. Descriptive file names. One default instead of many options. Consistent terms. Watch which files are never read, and which are read repeatedly (move those into the main file). Prefer scripts that run without being read. For canvas-loop, a script that prints one section of TEA.md or one function signature fits this.
- **Vercel, [AGENTS.md vs skills](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals)** (opened): baseline 53%, skill alone 53%, skill plus explicit instruction 79%, passive docs index 100%. Skills were not invoked in 56% of runs. The wording of the trigger changed results. One suite, one framework, authors' own "working theory". Their gain came from removing the decision to look up, not from smaller text.
- **Cursor, [dynamic context discovery](https://cursor.com/blog/dynamic-context-discovery)** (search snippet): fewer details up front, agent pulls the rest from files. 46.9% fewer tokens in MCP-tool sessions. Same direction as Anthropic.
- **Mintlify**: see section 1. A link map beat inlining everything. Accuracy was flat.
- **OpenAI and Cursor guidance on writing concise rules**: searched, nothing specific found. Unverified.

Where the sources disagree: Vercel says a passive always-loaded index beats on-demand skills. Anthropic says load on demand. The two reconcile as: always load a small index, load content by task. The canvas-loop agents already read TEA.md whole first, so the "decision to look up" is not the problem. The problem is size and the later source reads.

## 4. Measuring what agents use

- **Transcripts.** Claude Code writes JSONL transcripts with every tool call and result. A script can count bytes per Read/Bash result, split by path, and list which byte ranges of TEA.md were read. The head-to-head already did this by hand (bytes / 4). Make it a script and reuse it. Transcripts include file contents, so keep them private. See the [Claude Code monitoring guide](https://hackernoon.com/a-practical-guide-to-claude-code-logs-metrics-and-traces) (search snippet) and [Arize harness tracing](https://arize.com/blog/open-source-coding-agent-tracing/) (search snippet) for OpenTelemetry export.
- **Split files plus read logging.** Split TEA.md by section into files. Then the log of which files a build read is the usage measure. After 5-10 builds, files never read are cut candidates. Files read in every build go into the entry point. This is Anthropic's "ignored content / overreliance" advice.
- **Search-based access.** Grep calls in transcripts show what the agent looked for and could not find. Source reads of `src/browser/*` are doc gaps (already used in the issue).
- **[SkillTrace](https://libraries.io/npm/skilltrace)** (search snippet): pre-alpha tool that compares file-access traces with logs. Its author notes that content can influence an agent without a clean read event. Probably more than needed here.
- **Asking the agent afterwards.** Weak. Search found no study of agents reporting which docs helped. Related work finds self-reports shift with irrelevant framing ([Szeider, arXiv 2603.01254](https://arxiv.org/abs/2603.01254), search snippet) and that introspection tests often fail to show privileged access ([arXiv 2605.26242](https://arxiv.org/abs/2605.26242), search snippet). Use self-report for one thing: "what did you look for and not find?" Check each answer against the transcript. Do not use it to decide what to cut.
- **Outcome measures.** Tool-result tokens, turns, images viewed, cost with cache split, and a pass/fail on the piece. The pass/fail is what stops over-cutting.

## Candidate experiments for canvas-loop

All reuse the worksheet build from the head-to-head as the fixed task (baseline: 24k tool-result tokens, 13k from docs, 61 turns). Run each variant 3 times with fresh agents; one run is noise (the physics build varied 8k to 13k docs). Record docs tokens, turns, cost, and whether the piece passes the same check.

1. **Entry point plus split files, no rewriting.** Write a 2-3k-token `TEA-START.md`: contract, the ten most used calls with signatures, and a task-to-section table. Split TEA.md by its existing `##` sections into files one level deep, each with a table of contents. Tell agents not to read the whole file. Log reads. This is idea 1 of the issue and keeps all text, so it cannot lose rules. Expect the docs share to fall from about 13k toward 5-6k.
2. **Model rewrite of one large section with a removal list.** Pick `### Styles` or `## Sound` (both long). Have a model rewrite it with these rules: keep every identifier, default and bound verbatim; one signature plus one example per call; drop prose that restates a signature; drop general Canvas2D, TypeScript and animation explanations. Diff identifiers before and after with a script (every backticked token in the old file must appear in the new, or be on a reviewed removal list). Then run the worksheet or a sound piece on old vs new section. This tests the Anthropic recipe at low cost. Stop if identifier loss or pass rate drops.
3. **Question-set check before any agent run.** For the rewritten section, write 15-20 questions with exact answers from the old text (defaults, ranges, call order, error cases). Give a fresh model only the new text and score. Cheap, no render rounds. It catches dropped rules that the identifier diff cannot (conditions, ordering).
4. **Transcript script, then second-order fixes.** Write `bin/`-style script that reads a build's JSONL and reports docs bytes by file and section, source reads, and turn count. Use it for 1-3. Then fix the source reads (tab order, figure CSS, page driving) by adding those answers to the entry point, since each avoided source read also avoids follow-up turns, which the cost studies show matter more than raw tokens.

Not recommended: LLMLingua-class pruning, caveman-style fragment prose for the whole file (no quality eval exists), a self-report survey as the basis for cuts.

Dispositions: index plus split (adopt, trial 1); identifier-preserving rewrite (adapt, trial 2-3); mechanical pruners (reject); repomix compress for `src/browser/*` skeletons (later, only if agents keep reading source); llms.txt-style map inside canvas-loop (already covered by `agent-docs.md`). If trial 1 ships, file the result against the token-overhead issue.
