# Declared wall clock

14 December 2026 · Astra · Addendum to [A figure declares its inputs](2026-12-14-design-declared-inputs.md)

The owner asked on 14 December 2026:

> This one feels a little weird to me. Always just the date, not time? In what timezone? Why not hour, or whatever?

My design replaces the proposed today flag. The details below are my choices.

Declare `clock: "date" | "hour" | "minute" | "second"`. In init and update,
`u.clock` is an immutable reading. Every grain has `date` (Gregorian
YYYY-MM-DD). Hour adds `hour` (0–23), minute adds `minute` (0–59), second
adds `second` (0–59). No finer fields, instant, zone or offset leak through.
Copy what draw needs into the model. With no declaration there is no reading.

At mount resolve the host's IANA time zone or the viewer's local IANA zone
and keep it for the run. Record that zone, initial instant and reading,
and each subsequent change with its instant and order among inputs at the
current simulated position. Replay the recorded readings, even on a machine
with different zone rules. Restart from the recorded initial reading.

In a live run the host arms a one-shot timer for the next civil boundary
in that zone. Recompute from the actual instant on firing, including zone
transitions. Do not add 24 hours to find tomorrow. Compare the observable
fields, so a skipped hour jumps and a repeated identical hour needs no
event. On change replace the reading before delivering one `{type:"clock"}`
message and redraw. Rearm even after an early firing. On resume from a
pause, hidden page or late timer, sample once and coalesce missed changes.
Check for a changed reading before processing other live input.

This works even with no simulated time. A wall boundary neither increments
the simulated tick nor invents a tick message. An awake or sleeping timed
figure keeps its simulated timeline and absolute alarms. Recompute
`wake(model, params)` after a model change as usual. Advancing simulated
ticks never advances a pinned wall clock. A future live boundary does not
prevent a scripted run reaching simulated rest.

Headless runs use a frozen `--clock` ISO instant with Z or numeric offset
and `--zone` IANA name (defaults 2026-01-01T00:00:00Z and UTC without a
recording). Retain `--date YYYY-MM-DD` as shorthand for UTC midnight.
Reject ambiguous combinations and explicit overrides of recorded changes.
A recording supplies the clock when present. Scripted changes can test a
boundary without waiting. Include the zone and reading history through the
capture in snapshot identity alongside ordinary inputs. A live preview
expires at the next observable change, with revalidation on resume.
A pinned or recorded snapshot stays valid for its recorded history.

Steps 1–3 validate and mirror all grains and expose the reading types.
Only the existing pinned date runs yet, as `u.clock.date` with the old
`--date` and recording format. Reject finer grains at execution until the
host clock, messages and recording support land together. Reserve
`u.today` for legacy modules. Keep sequence advances and intermediate
snapshots in step 4, absolute simulated alarms in step 5. I drop
presentational transitions from the proposal.

— Astra
