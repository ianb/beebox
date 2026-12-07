# Producing the sketch docs from the facts base

The YAML files here are the source of truth for what the sketch docs say.
`docs/start.md` and the topic files `docs/<name>.md` are produced from them
by an agent following this procedure. Do not edit a produced file by hand:
change the base, then produce again. Fields and tiers:
`beebox/docs/implemented-plans/canvas-loop-doc-staging.md`, "Ontology".

1. **Take a threshold:** `core`, `index` or `topic`.
2. **Read every facts file** in this directory.
3. **Write `docs/start.md`:**
   - First line: `# Writing a canvas-loop sketch`. Second:
     `<!-- Produced from canvas-loop/facts/ at threshold <t>; edit the base, not this file. -->`.
   - The loop: the `the-loop` fact and the other `contract` core facts.
   - The core facts, grouped under short headings you choose, in an order
     where each fact comes after the facts in its `needs`.
   - Threshold `index` or `topic`: a section `## Index`, then one line per
     facts file that holds `index` facts, in this form:
     `- **<facts file name>**: <what the file holds>. Names: <the index facts' text, joined> → <pointer>`.
     "What the file holds" names its sections and subjects concretely enough
     that an agent knows when to open it ("per-frame CPU and GPU timing, the
     work counters and their budgets, …"), not only its title; for a file an
     agent should open on a signal, say the signal ("open it when a run is
     slow or prints a cost warning"). It states no rule, and every backticked
     name in it is in a published fact. The pointer at `topic` is the topic
     file (`[helpers.md](helpers.md)`); at `index` it was a section of the
     retired TEA.md or BRUSHES.md.
   - At most 15,000 characters (Claude Code shows a 2 KB preview of a Bash
     output over about 30,000). To make room, first shorten index lines'
     "what the file holds"; then move a core fact to `index` or `topic`
     with the evidence in its `why`.
4. **Threshold `topic`:** write one `docs/<name>.md` per facts file from its
   `index` and `topic` facts, in base order, under headings you choose.
5. **Text.** Use each fact's `text` verbatim where it reads well in place.
   Fact texts keep the links they were seeded with from the retired TEA.md
   and BRUSHES.md. Rewrite them to work from `docs/`: `./src/…` → `../src/…`;
   a link into a TEA.md or BRUSHES.md section (`./BRUSHES.md#effects`,
   `#pictures`) names the topic file whose facts carry that section as
   `source` (`[picture](#pictures)` → `[picture](draw-pictures.md)`), with an
   anchor only for a heading of that file or of `start.md`. A link rewrite alone is not an edit. Where you change wording, keep every backticked identifier,
   number, default and bound, and list the fact id for the fidelity pass.
   You may drop repeats between facts. Do not add a fact: a missing fact goes
   into the base first. `omit` facts and facts above the threshold appear
   nowhere, including facts held for a later stage (`why` starts
   `held for the D comparison:`).
6. **Run the checks** from `canvas-loop/` (not `pnpm test`, which also runs the GPU suite):
   `FACTS_THRESHOLD=<t> node --import tsx --test test/docs/facts.test.ts test/docs/facts-coverage.test.ts`.
   Fix every failure, in the base or the produced file.
7. **Fidelity pass** on every edited fact, one fact at a time, by a fresh
   model that did not produce the file: give it the fact's `text` and the
   produced passage; it answers `same`, `missing` or `changed: <how>`. Fix
   each answer that is not `same`, and run the pass again on that fact.
8. **Commit** the base and the produced files together. The commit message
   names the threshold and lists the edited fact ids with their pass result.
