---
title: "\"Today\" view as a recurring procedure"
workstream: unknown
area: beebox
priority: backlog
---

Rather than build a hardcoded "today" page like Obsidian's daily notes, make it a procedure that emits a `daily-digest` card each morning. Aggregates whatever the boxholder configures: today's calendar, recently arrived inbox, jobs run overnight, the latest capture-session summary, fresh commits. Renders as a regular card with the box's existing view machinery — no special UI path.

Optional / opt-in during initial box setup, edited like any other procedure. Fits the agentic-composition model: today-view isn't a feature, it's a pattern. Different boxes want different aggregations (a hearth box vs. a research box vs. a family box) and the procedure form lets them differ without core changes.

## Note 2026-12-17 (Lifestreams review)

The [Lifestreams review](../../research/lifestreams-review.md) has two findings for this design. In the one logged study of such a system, most summaries people ran were of what is coming (day and week ahead), so that part should lead the digest. The digest should also stay a dated card that is not rewritten, so an earlier day reads as it did then. The digest needs todos, reminders and schedules in one time order; nothing produces that today.
