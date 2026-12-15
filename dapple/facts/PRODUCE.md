# Producing the figure docs from the facts base

The YAML files here are the source of truth for what the figure docs say.
`docs/start.md` and the topic files `docs/<name>.md` are produced from them
by an agent following this procedure. Do not edit a produced file by hand:
change the base, then produce again. Fields and tiers:
`beebox/docs/implemented-plans/dapple-doc-staging.md`, "Ontology".

1. **Take a threshold:** `core`, `index` or `topic`.
2. **Read every facts file** in this directory.
3. **Write `docs/start.md`:**
   - First line: `# Writing a dapple figure`. Second:
     `<!-- Produced from dapple/facts/ at threshold <t>; edit the base, not this file. -->`.
   - Publish the core facts from contract.yaml in order. Start with the
     whole pinwheel source from src/examples/pinwheel/figure.ts. Keep
     the line references in sync. Follow with the short loop, five-line
     still and task routes. Put the full contract and loop in contract.md.
   - At threshold `index` or `topic` finish with `## Index` and one line per
     file holding index facts. Use `- **<name>** [description](<name>.md)`
     at topic threshold. The description names the task or signal to open
     the file for and includes every backticked identifier from its index
     facts. Keep the complete lists of names in the topic facts. An index
     fact can repeat names already published in the topic.
   - Say that topic files sit beside start.md in docs/. Route rotate, scale
     and clip to draw-layout, drag, hover, pan and zoom to input-messages,
     pan and zoom to regions, React and DappleFigure to USING.md, debugging
     tools to perf, dapple sheet to animation-principles and dapple animate to pixel-art.
   - At most 8,000 characters. All twelve builds in the second head-to-head
     read this whole file and carried it through subsequent requests.
     The owner said on 14 December 2026, "Reducing the starting docs is good.
     One solid example is probably of the utmost importance, and it can infer
     a lot from that". The choice of the pinwheel is the agent's.
4. **Threshold `topic`:** write one `docs/<name>.md` per facts file from its
   `index` and `topic` facts, in base order, under headings you choose.
   Put this navigation line first, above the title and provenance comment:
   `[Figure index](start.md#index) · [Figure contract](start.md#the-contract)`.
5. **Text.** Use each fact's `text` verbatim where it reads well in place.
   Fact texts keep the links they were seeded with from the retired TEA.md
   and BRUSHES.md. Rewrite them to work from `docs/`: `./src/…` → `../src/…`;
   a link into a TEA.md or BRUSHES.md section (`./BRUSHES.md#effects`,
   `#effects`) names the topic file whose facts carry that section as
   `source` (`[effects](#effects)` → `[effects](effects.md)`), with an
   anchor only for a heading of that file or of `start.md`. A link rewrite alone is not an edit. Where you change wording, keep every backticked identifier,
   number, default and bound, and list the fact id for the fidelity pass.
   You may drop repeats between facts. Do not add a fact: a missing fact goes
   into the base first. `omit` facts and facts above the threshold appear
   nowhere, including facts held for a later stage (`why` starts
   `held for the D comparison:`).
6. **Run the checks** from `dapple/` (not `pnpm test`, which also runs the GPU suite):
   `FACTS_THRESHOLD=<t> node --import tsx --test test/docs/facts.test.ts test/docs/facts-coverage.test.ts`.
   Fix every failure, in the base or the produced file.
7. **Fidelity pass** on every edited fact, one fact at a time, by a fresh
   model that did not produce the file: give it the fact's `text` and the
   produced passage; it answers `same`, `missing` or `changed: <how>`. Fix
   each answer that is not `same`, and run the pass again on that fact.
8. **Commit** the base and the produced files together. The commit message
   names the threshold and lists the edited fact ids with their pass result.
