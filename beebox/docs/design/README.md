# docs/design/ — engineering rationale

Why the system is shaped the way it is. These files answer *why*, never *how to*. (The former peer, the stack
decisions log, is frozen as a dated report: [`../reports/stack-decisions-2026-09-04.md`](../reports/stack-decisions-2026-09-04.md).) The onboarding
narrative lives in [`../architecture/`](../architecture/AGENTS.md); the values
compass is [`../architecture/spirit.md`](../architecture/spirit.md) — **design
serves the values written there**; spirit.md's "if the architecture contradicts
this, the architecture is wrong" is meant literally (the boxholder wrote it and
meant it, then forgot it existed — reasserted 2026-07-04).

This directory replaces the former monolithic design doc, rewritten to
the boxholder's rulings in [`../implemented-plans/design-reconciliation.md`](../implemented-plans/design-reconciliation.md)
(2026-07-04). Anything labeled *aspiration* is deliberate design intent the
code doesn't fill yet — don't read it as description.

## Files

- [Interface-as-cards background](interface-as-cards-background.md) — earlier exploration preserved for context; the linked current plan governs implementation.

- [`representation.md`](representation.md) — the anchor principle: the representation mirrors the shape of the idea (Engelbart); strict validation with deliberate, scarce escape valves; cards that aren't domain ideas (husks, landmarks) are still ideas; the box acts forward only where the kept record can undo it.
- [`identity.md`](identity.md) — what this is: OS as the ambition, shared boxes (one sharing granularity each), web UI as the privileged surface, documents as the record, runs on a full computer only (local or remote), never serverless.
- [`interaction-model.md`](interaction-model.md) — idle-by-default background engine AND definitely also a chatbot; proactivity as active ambition; connectors as the external-service boundary; sync-as-event.
- [`processing.md`](processing.md) — what `bbx engine wakeup` and the reactor actually do (verified against code), what "processing" an item means, the question loop, sessions.
- [`durability-and-provenance.md`](durability-and-provenance.md) — committing makes it durable and real (with the chat-messages exception); the filesystem is the index; provenance as aspiration with `{% source %}`/`{% quote %}` as the current attempts.
- [`trust.md`](trust.md) — two axes: trust to act (question → confirmation → automatic, question rules) and trust to keep (nothing thrown away; quick chat as a documented compromise); paperwork lives on as schema process-fields; the confidence vocabularies.
- [`privacy-and-egress.md`](privacy-and-egress.md) — one box, one circle of sharing; nothing leaves the box without a grant; box content stays out of the public repo.
- [`teaching.md`](teaching.md) — the teaching relationship and what shipped of it (retro, personality/guide cards, briefings, category rules); proposals still ambition.
- [`extensibility.md`](extensibility.md) — knowledge over plugins (active plan; neither exists yet); composition over new infrastructure; where "modes" vocabulary stands.

The Laws (Saving, Cards, Checking, and Quoting, with its tiebreak: when unsure whether a change is a fix or a reword, it is a reword) govern fidelity to the user's voice and memory; their home is THE_LAWS in `src/core/agent-guide/guide.md`.

Former design.md sections that were pure pointers after reconciliation:
triage pipeline → [`../triage.md`](../triage.md); calendar →
[`../connectors/calendar.md`](../connectors/calendar.md); scheduling → [`../scheduler.md`](../scheduler.md)
and [`../chat/schedules.md`](../chat/schedules.md).

## Retired sections

Moved verbatim to [`../implemented-plans/design-md-retired-sections.md`](../implemented-plans/design-md-retired-sections.md):

- **§3 File formats and envelopes** — taught the XML envelope; cards are YAML frontmatter + markdown ([`../cards/format.md`](../cards/format.md)).
- **§9 Commands as files** — command cards are removed; actions flow through reactor jobs + `bbx engine finalize`. The paperwork idea survives as schema process-fields (see `trust.md`).
- **§10 Untrusted-content tokenization** — deferred idea, never picked up.
- **§11 Sidecars / agent-hidden JSON** — deferred idea, never picked up.
