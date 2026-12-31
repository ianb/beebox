---
description: "Runs a command or agent task on a recurring cadence you set (a repeating time pattern, a one-time timer, or a recurrence rule), and tells you when one starts failing."
---
# Schedules

A box is a directory of your data, kept under version control with a full
history of changes (using git); a card is a markdown file with a structured
header; the agent is the coding agent (Claude Code or Codex) that operates the
box. A schedule is a recurring or one-shot task defined as a card, plus a
background process that keeps them running.

**What it does for you**

- Runs a task on your own cadence: a repeating time pattern, a one-time "at"
  time, or a recurrence rule, without you needing to remember to trigger it.
- Can name the time zone its clock times are written in, so a 6:30 job stays at
  6:30 there across clock changes (new, 29 December 2026). A schedule that names
  none is read by the machine's clock, not the box's time zone setting.
- Waits while a chat is replying or has work running in the background, and runs
  between replies. A schedule whose author marks it safe can run during a reply;
  if that mark is wrong, it can overwrite an edit the chat has not yet saved to
  history.
- Recovers from your computer sleeping through a scheduled window by firing
  the missed run on the next check rather than skipping it silently.
- Tells you (in chat, or another proactive channel) when a scheduled task
  starts failing or goes overdue, rather than failing quietly forever.
- Lets you run any schedule immediately from the dashboard instead of
  waiting for its next tick, and turn one off without deleting it.
- Shows what each run did. A scheduled task ends its run by writing a short
  summary (a headline, a few lines of detail, and a priority of normal or
  attention); the dashboard shows the latest run's priority on each
  schedule's row, the headline when it needs attention, and a history of the
  recent runs. A run that found nothing to do reads as fine rather than
  "waiting".
- Starts a full processing pass by itself when a job card is waiting that no
  connector-specific schedule would pick up (for example the follow-up to a
  question you answered, or a batch of scanned items). The scheduler checks
  for these on each pass, starts at most 24 a day, spaces out retries, and gives
  a job up after seven days; the card stays and a health check names it.
- Waits instead of failing when a schedule needs a connector (e.g. Gmail)
  that is not currently configured.

**What it needs**

A machine that stays on, so the background process can check for due
schedules. See [../install/index.md](../install/index.md).

**How it works, briefly**

Schedules are `scheduled-script` cards (kept under `_config/schedules/`),
checked every 60 seconds by a background process that runs whatever is due. One box's schedule failing does not
affect another box on the same machine. When the underlying model engine is
out of quota, a due script skips cleanly and is marked "waiting," not
"failing," and you're told once per episode.

**Limits**

A recurrence rule with no start date begins at midnight UTC of the day it last
ran (today, for a new one), so times of day are in UTC unless the rule sets its
own start; a rule that counts occurrences or needs an exact interval phase must
set one, and so must any recurrence rule that names a time zone. A repeating time
pattern set between 1 and 3 in the morning can be skipped or repeated on the night
the clocks change. The run history is kept on the machine, not in the box, and holds the last
twenty runs of each schedule. A hung scheduled script is eventually stopped along with everything it
started, rather than left running forever, but the documentation does not
describe a way to run schedules without a machine that is on and reachable
when a schedule is due.

**Go deeper**

[../reference/cards/scheduled-script.md](../reference/cards/scheduled-script.md),
[../reference/bbx-commands.md](../reference/bbx-commands.md),
[procedures.md](procedures.md)
