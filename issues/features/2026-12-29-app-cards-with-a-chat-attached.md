---
title: "A card that works as an app, with the chat attached: what the box needs for it"
workstream: app-cards
area: beebox
needs: [design]
labels: [views, navigation, schedules]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-main — promoted from a box's feedback note, with the developer's decisions of 2026-12-29
---

A box agent built a view that a person works through each day: a reader over a
connected message source, with buttons that mark items read. The person uses
the page first and the chat second. The developer's description: it should feel
like an app with a chat attached, and not like a chat with an app embedded.

The box agent kept a list of what got in the way. The developer went through
the list on 2026-12-29. This issue holds the result. Each item below is the box
agent's report unless it says otherwise. The reports are not checked against
the code. Check each one before acting on it.

When a person goes "into" a place, they go for a purpose. For this reader the
purpose is monitoring. One card answers that purpose. Other arrivals, such as a
notification, can name a deeper card and skip the front one. A place can hold
several app cards. Only one of them is the way in.

## Decided: do

1. **An agent can open a card full screen.** When the agent opens a card for
   the person, it can ask for the focused, full-width presentation. Report: on
   a desktop every card address opens the chat page with the card in a
   half-width pane, and no address or setting opens the card focused, so the
   focused state cannot be linked.
2. **A place names its home card with a clear ref.** Report: the place borrowed
   the landmark's `intention.ref` for this. An intention means "what to do
   next" and gives way when a real next step points at another card. The home
   card needs its own ref on the landmark.
3. **A schedule can name a time zone.** Report: a schedule for 6:30 in the
   morning local time woke at two UTC times and worked out in shell which one
   counted.
4. **Command-line faults.**
   - `bbx source run` exits 75 when the read worked and nothing changed. Its
     help and the sources doc do not say so. A calling script reads it as a
     failure.
   - `bbx trick` prints its whole help text when a trick exits non-zero on
     purpose. The reason is buried in a schedule's log.
   - `bbx browser screenshot --card` reports any `role="alert"` on the page as
     "view error", including a notice the view itself shows.
5. **`Markdown` in a view does not trust its text by default.** Report: the
   component treats its text as the box's own, so card tags, buttons, HTML and
   links into the box all work. A view that shows other people's messages has
   to neutralize each of these by hand. The developer's direction: trust is
   stated positively by the caller. Text is untrusted unless the call says it
   is the box's own. This changes existing callers.

## Decided: design first

These need a written design and the developer's answer before implementation.

6. **A view's button runs a box action with no agent.** Report: a view can
   write a file, but its button cannot run a box script. "Mark read" therefore
   goes through a log and a schedule that checks it every few minutes, so the
   source lags the button. An activity trigger runs box code on a press, but
   only while armed in one chat with the card in the side pane, it expires, and
   each press costs an agent turn. The developer's question: a view is HTML
   that the box writes, so what stops it from calling back to the server? If
   there is no path from a view to a non-agent server action, that is the gap.
   A button and an agent should use the same declared action, with one log.
   The open decision
   [Isolate agent-written view and figure code](../decisions/2026-11-13-isolate-view-and-figure-code.md)
   bears on what a view may call.
7. **Schedules wait while a chat reply or a procedure runs.** Report: a check
   that runs every five minutes stopped for about an hour while an agent
   worked in a chat. That is the time when the person presses buttons. One
   option is a schedule that declares it is safe to run beside a chat. The
   developer did not know about this behavior. It needs thinking: why the
   wait exists, which schedules it protects, and what is safe to let through.
8. **`?view=` picks a view by file name.** Report: a second view for the same
   card type cannot be opened for a trial, because the first view by name
   always wins and `?view=` does not take a view's file name. The trial needed
   a temporary card type. The developer rates this important and wants it
   designed well: how a view is named, how a link selects one, and how a
   person or agent compares two.
9. **A compiled guide doc goes stale after its card is edited.** Report: a
   chat or a scheduled pass read old rules until `bbx docs refresh` was run by
   hand. The developer asked for a recommendation. Suggested direction, not
   checked against the docs generator: make staleness impossible to read. The
   reader of a compiled doc compares it with its source and recompiles when
   the source is newer. A refresh on commit covers only edits that pass
   through a commit.

## Decided: no change

- **The chat stays persistent**, as it is now. No new chat for each visit.
- **Keyboard shortcuts in views are out of scope.** This drops two reports:
  the message box takes keyboard focus when a card is focused, and a hidden
  card's key listener still runs.
- **Compaction as a page break** is a separate subject. See
  [Mark a tangent in a chat, then resume the earlier topic](2026-12-29-tangent-markers-and-resuming-an-earlier-topic.md).

## Reported, not decided

The developer did not rule on these. They are recorded so they are not lost.

- Returning to a place lands on its home card and shows a count of what is
  waiting.
- An app card points to its guide and current state, which any chat opened on
  it loads.
- A link opened from chat or from a digest leaves no record a card can use.
- A trial mode where a view's writes go to a scratch folder.
- Opening a disclosure in a view is not reported to the agent.
- A view is not told its height, so panes that scroll on their own must find
  and measure the card's frame.
- A view that scrolls inside its own panes loses the automatic "scrolled"
  report.
- A card page opened in the box browser attaches to the person's current
  chat, so an agent's test presses appear in that chat's activity list.
- The "Properties" tab lies over the top right of a full-bleed view.
- The mark button is missing when a card is full screen. Fixed 2026-12-30:
  [full-screen controls](../closed/features/2026-12-30-top-bar-controls-and-commenting-in-full-screen.md).
- Pipelines are heavy to make and should be closer to scripts.

## 2026-12-29: items 1 to 9 built (app-cards)

Each "do" and "design first" item is built. See the plans
[app cards](../../beebox/docs/implemented-plans/app-cards.md) and
[the four designs](../../beebox/docs/implemented-plans/app-cards-decisions.subplan.md).
Still open: only the "Reported, not decided" list, which waits for the developer.
