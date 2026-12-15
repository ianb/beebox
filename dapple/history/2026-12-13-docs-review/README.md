# The review of the documentation for agents, 13 December 2026

A record of a finished review. It describes the docs as they were at
commit `edf40d8`; names and line numbers in the files here are that
commit's (the vocabulary changed afterwards).

## What the owner asked for

13 December 2026: "sounds like we also need to do a review of the
documentation for agents. One to review the contents, one to review the
layout, one to review the accessibility (literally can agents finds and
traverse to the docs). Including hopefully the knowledge audit system we
use in beebox, though it should be relatively lightweight".

The same day, on how hard to push the audit: "knowledge audits don't have
to be adversarial or a huge deal. It's okay if the docs are good enough! We
don't have to A/B test a bunch of stuff if the docs work as is!"

## What was done, and by whom

| Review | By | Result |
| --- | --- | --- |
| Contents: does each statement match the code? | Astra 6.3 (gpt-6.3-astra), read-only | 50 findings: [contents-findings.md](contents-findings.md). |
| Reachability: can an agent get from each entry point to each doc? | Claude | 11 findings, listed as Part B of [fixes-report.md](fixes-report.md). A link check of 209 links found none broken; the findings were about docs the package did not ship, diagnostics naming files an installed package lacks, and entry points (`--help`, warnings, the site) that did not point to docs. |
| Layout: is the split into files and the reading order right? | Claude | Deferred on purpose until the vocabulary was settled, then done as part of that work: `docs/start.md` opens with two complete figures and an index of topics. |
| Knowledge audit: do fresh agents, given a project that uses dapple, find and use the docs? | Claude (harness and runs) | [test/docs/knowledge-audit/](https://github.com/ianb/dapple/blob/main/test/docs/knowledge-audit/README.md) holds the audits and a table of every run. |

Astra then fixed the contents and reachability findings
([fixes-report.md](fixes-report.md)); Claude reviewed, ran the GPU checks
and committed. One item in that report was left for the owner (a facing
correction in the Busy Square gallery figure) and is not followed up here.

## What came out of it

These are the lasting changes. The owner's instructions are quoted; the
rest are the agents' choices.

- **An installed package's own docs are the canonical ones.** The owner,
  13 December: "Does this mean the agent has to hit the live site to see
  the docs? It should be able to see the docs from within the installed
  package, those are the canonical docs for what it is using." The package
  ships `docs/`; the site's copy says so.
- **`llms.txt` with full URLs.** The owner: "we can use llms.txt sure.
  Apparently we have to give full URLs with domain name/etc (without it
  agents aren't always allowed to traverse a link)".
- **`--help` points to docs**, with a section link where one fits. The
  owner: "dapple --help should probably say something about docs (or every
  subcommand --help should point to docs too)" and "maybe --help should
  point to a deep doc link if that's appropriate."
- **A short skill, an AGENTS.md paragraph, and `cli agent-setup`** to
  install either (`for-agents/`). The owner: "I think we should have a
  short skill that points to the docs, with enough description to know when
  to use the skill"; "we should support codex skills too."
- **Historical documents moved to `history/`** (see [the index](../README.md)).

## Limits of this record

- The contents review did not render on the GPU or use a browser.
- The knowledge audit ran in print mode, where the model never invoked the
  skill as a skill; only the AGENTS.md paragraph is a measured entry.
- Whether Codex and Antigravity follow the symlinked skill directory that
  `agent-setup` makes was not tested.
