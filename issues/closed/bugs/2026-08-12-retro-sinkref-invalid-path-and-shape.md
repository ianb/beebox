---
title: "Retro scan emits an impossible sinkRef, and sink/sinkRef should nest like `learning`"
workstream: bug-burn-down
area: beebox
needs: [design]
labels: [retro, vocabulary]
filed-by: agent
discovered-by: agent
discovered-in: main session — bbx feedback triage from a real box
priority: important
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Part 1 is fixed: no lesson is lost. Part 2, one nested shape for both records, is not done: it changes no result and needs a reader for both shapes.

Two related problems in how a retrospective observation names where its learning
belongs.

## 1. The bug: an unreachable sinkRef discards learnings

A retro scan produced `sinkRef: config/procedures/build-course.guide.card` for
three observations. Guide cards live at `config/<domain>.guide.card` — never
under `config/procedures/` — so that path can't exist, and no guide card covered
the domain those observations were about. The integrate step had four real
candidate guides and none fit, so rather than force a domain mismatch it dropped
all three and filed feedback.

**Three learnings were discarded.** That's the cost: the retro pipeline exists to
make beliefs durable, and a malformed sink silently sends them nowhere.

Two fixes, only one of which is engine work:

- **Constrain the observer** so `sinkRef` can only be an existing guide card path
  or absent. `src/core/retro/observations.ts:39` types it as a bare optional
  string with a `describe()` telling the model the convention — which the model
  did not follow. A prompt that can emit an impossible value will eventually
  emit one; validate against the real candidate set instead.
- **Create the missing guide** so the domain has a home. That's box content and
  the boxholder's call, not a code change — and it doesn't fix the general case.

Also decide what integrate should do with an unresolvable observation. Dropping
it silently (beyond the feedback note) is the current behavior and it loses
work; parking it for review would not.

## 2. The shape: two vocabularies for one idea

The same concept — *what did we learn, and where does it go* — has two shapes:

| | Retro observation (`retro/observations.ts`) | Question learning (`question-followup-job.ts`) |
|---|---|---|
| shape | flat siblings | nested object |
| fields | `proposal`, `sink`, `sinkRef` | `learning: { sink, ref, proposal }` |

Identical trio, two spellings. Retro should nest to match — `sink: { ref }` or
the `learning`-shaped equivalent — so one vocabulary covers both subsystems.

Worth checking before doing it: observations are the observer's **structured
output schema**, so changing the shape changes an LLM output contract and the
observer prompt, not just field names. `src/core/retro/report.ts:85` (moved to `beebox/src/core/retro/scan/report.ts`) reads
`obs.sinkRef`. And confirm whether observations are persisted in retro run state
— if they are, this needs a migration rather than a rename.

Re-reviewed 2026-10-30: still unconstrained, and the schema's own example path is now wrong: it says config/intake.guide.card, but guide cards live at _config/*.guide.card.

Out of date in the body above: Add to part 1 that the sinkRef describe() example and observer.ts:45 point at the pre-v2 'config/' prefix, so the prompt itself teaches an unreachable path; update file references to observations.ts:39 and scan/report.ts:86.

## 2026-12-26 note

Part 1 is fixed in the engine. The scan gives the observer the box's
`_config/*.guide.card` list, and the wrong `config/` example is gone. A `sinkRef`
that names no guide card is dropped before the ledger, with a warning; the
observation is kept. The integrate step already picks a guide itself when there is
no `sinkRef`.

What remains:

- What the integrate step does with a guide lesson when no guide covers its domain.
  It can still skip the lesson with a reason in the report.
- The nested shape in part 2. Observations are stored in
  `.beebox/retro/observations.jsonl` (`beebox/src/core/retro/scan/ledger.ts`), so a
  new shape needs a migration, or a reader that accepts both.

## 2026-12-26, second note

The first remaining item is done. When no guide covers a lesson's domain, the
integrate step (`beebox/templates/procedures/process-retrospective.procedure.card`)
now creates a question card with the proposed text, or adds it to an open question.
It no longer skips the lesson. This is an instruction to the agent; no test covers it.

Only part 2 remains: the same three fields are flat in a retro observation and nested
in a question's `learning`. No lesson is lost by that. It is a consistency change, and
it needs a reader that accepts both shapes.
