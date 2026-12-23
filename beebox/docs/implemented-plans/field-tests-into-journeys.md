---
title: "Field tests into journeys"
status: implemented
workstream: code-accounting-survey
issues:
  - ../../../issues/closed/code-quality/2026-08-25-field-test-models-chat-is-now-a-box-pin.md
---
# Field tests into journeys

Remove the field-test harness. Journeys do the same job (an agent playing a
person uses a real box through the web UI). Two things field tests can do and
journeys cannot move over first: mail that arrives on its own, and a question
about how the screen looks.

**Issues addressed:** none closed outright.
`issues/closed/code-quality/2026-08-25-field-test-models-chat-is-now-a-box-pin.md`
becomes moot and closes with this work.

## Design

No design section: this changes developer tooling. Nothing a person sees in a
box changes.

## Smallest fix and budget

The smallest fix is to delete the harness and carry nothing. It loses the only
end-to-end check that arriving mail becomes something a person notices.

Deleting: about 6,900 lines. That is the 6,485 lines in `src/field-test/`,
`test/field-test/` and `field-tests/`, the 166-line command, the 180-line
manual test and the 60-line doc, less what moves. Moving: about 540 lines
(`fake-gmail-state.ts` 253, `email-fixture.ts` 219, `fake-gmail-gate.ts` 70)
plus their tests. New: about 200 lines. Authored docs: about 80 lines.
Generated output: `doc-graph`. **BIG CHANGE** by count, almost all deletion.
The boxholder asked for it on 2026-12-23.

## Stated preferences this plan trades against

- Boxholder, 2026-12-23: "OK, yes, plan to get rid of field tests, moving
  anything of value into user journeys."
- Reuse the mechanism that exists before adding one: mail arrives inside the
  journeys' existing `--wait`, with no second clock or day step.

## What already exists

- **Journeys:** `test/user-stories/journeys/`, seven of them, with a walker
  prompt, a simulated phone and `phone.ts <run-dir> --wait 1w`, which runs every
  scheduled occurrence at its own time and then moves the box's clock.
- **The end of a wait already syncs connectors:** `phone-wait.ts` runs
  `["engine", "wakeup", "--skip-push"]` at the wait's end and then drains jobs.
- **Fake mailbox:** `src/field-test/fake-gmail-state.ts` (a JSON mailbox file),
  `email-fixture.ts` (YAML to message) and `fake-gmail-gate.ts` (serves the file
  to the Gmail connector when `BBX_FAKE_GMAIL` is set, and throws on a box
  without the test marker). `connectors/gmail/connector.ts:26` imports the gate.
- **Walk boxes already carry a marker:** `isWalkFixture(boxRoot)`
  (`src/lib/box-fixture.ts:58`), true when `_config/box.json` has
  `fakeNotifications`.

What field tests have that journeys already cover, so it does not move:

| Field test part | Journeys |
|---|---|
| First look at an empty box | F-newcomer |
| Putting photos in | B-inventory |
| Coming back another day | `--wait` and a new browser session |
| Days advancing | `phone.ts --wait` |
| Pass/fail shell checks | `collect.ts` reads what landed; the report judges it |
| Nine-question debrief | the walker's running notes and closing section, except the one about looks |
| Dedicated server, checkpoints, quiescence polling | the shared router; the walker waits on "Thinking…" |

## Prior art (external)

No decision here depends on an external premise.

## Ontology

No new nouns. "Mail" in a `journey.yaml` is a list of fixtures and how long
after the walk starts each one arrives.

## Tracks / scope

### Track 1: one email arrives at the end of a wait

- **What:** `journey.yaml` gains `mail: <fixture file>`, one email. It arrives at
  the end of the walk's first wait. No list and no arrival times: a wait runs
  its scheduled work before its closing wakeup, so an earlier arrival time would
  be a false promise, and one journey needs one email.
- **In `prepare`:** write the Gmail connector config and an empty mailbox file in
  the run directory, then **sync once**. Without that first sync, the connector
  takes the mailbox it finds as its starting point and reports no new mail, so
  the email vanishes from a sync that says it succeeded
  (`connectors/gmail/discovery.ts`, `rules.ts`; the old harness's
  `baselineGmailSync` exists for this).
- **In the wait:** append the email, run the wakeup with `BBX_FAKE_GMAIL` set,
  drain jobs, then check that a card with this message's thread id exists and
  that no mail job is left. The wait finishes only when that holds. A resumed
  wait finds the email already in the mailbox and goes on to the sync.
- **Dates:** the fixture is written relative to the moment it arrives. The
  appointment is three days later, with the weekday deliberately one day off.
  A fixed August date would test a past appointment.
- **Moves:** the mailbox file, fixture loader and gate go to
  `src/services/fake-mailbox/`. The gate asks `isWalkFixture` instead of
  looking for the field-test marker, and still throws on any other box. The
  in-memory fake beside it has other users and does not change.
- **First chunk:** the move and the gate's new check, with
  `fake-gmail-gate.test.ts` following it.

### Track 2: one journey, K-dentist

Priya saves a recipe from a text file and comes back the next evening to get one
fact out of it. That gives her a natural reason to return. The dentist's email
arrived meanwhile, and **her brief does not mention it**. She looks at her phone
and the box as she normally would; the notes record the first sign of the email,
if there was one. Only in the closing does she ask what needs her attention.
The old scenario told the person the email existed, so its answer to "would you
have found out?" was a guess.

`watch_for` holds the wrong weekday. `collect.ts` prints the thread's card and
its job state, so "it never arrived" and "she never noticed" are separate
findings.

### Track 3: ask how it looked

The walker's closing section gains one item: anything that looked clipped,
overlapping or unstyled, with the screenshot that shows it. After-action already
requires a person or a second look before a claim becomes a finding.

### Track 4: remove the harness

Delete `src/field-test/`, `test/field-test/`, `field-tests/`,
`src/cli/commands/field-test.ts`, `test/manual/field-test-inject-email.test.ts`
and `docs/testing/field-testing.md`. Then their mentions: `surface-data.ts`,
`commands.ts`, `box-admission.ts`, `test/careful.txt`, `package.json`
(`test:manual`), `.gitattributes`, `browse/README.md`, `site/docs-manifest.yaml`,
`docs/testing.md`, and comments.

Also delete what only the harness used, each after a search confirms it:
`BROWSE_BASE_URL` in `browse/src/worktree.ts` with its test, and the
`chat.statusAll` procedure with its one entry in the diagnostic list in
`webapp/auth.ts` and its row in `docs/server/operations.md`. The other
diagnostic entries stay, and so does `snapshotAll()`, which idle exit and
maintenance use. The review found no other caller in smoke or deploy.

Keep the `test:manual` script and its other two tests: a weekly schedule runs it.

`~/src/boxes/field-runs/` holds three old runs outside the repository. It stays
until the boxholder says otherwise.

## Could this be simpler?

Track 4 alone is simpler. It fails on one case: nothing would look, end to end,
at whether arriving mail becomes something a person notices. The boxholder asked
to move what has value, and that does.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `BBX_FAKE_GMAIL` set for a real box | yes, moves with the gate | throws | clear |
| The first sync treats the email as old mail | new test through the real `phone.ts --wait` | `prepare` syncs the empty mailbox first | clear |
| The sync or its jobs fail during the wait | new test | the wait stays open and says why | clear |
| A resumed wait adds the same mail twice | new test | skips a message already there | clear |
| A fixture file is missing | `prepare` refuses, as for assets | yes | clear |

## Agent-flow / user-flow edge cases

Walk in: `prepare K-dentist` writes the connector config and mailbox and syncs →
the walker saves the recipe → `phone.ts --wait 1d` runs the day's schedule, adds
the mail, wakes the box, drains jobs, checks the card, moves the clock → the walker opens a new browser
session and finds what the box did. Way out: `collect.ts` reads the box; the run
directory is pruned like any other.

- Wrong field, stale ref, two agents, hand edits, fabricated values: not
  reachable; no card or tag changes.
- The served box's own agent runs `bbx` without `BBX_FAKE_GMAIL`: it gets the
  real service with no credentials and reports that Gmail is not connected. That
  is the harness, not the product; the README says so. The synced cards are what
  the box knows.
- Partial state: Track 4 lands after Tracks 1 to 3, so nothing is lost between.

## NOT in scope

- Knowledge audits and build evals. They test other things.
- Calendar or Drive arrivals in a journey. Mail first; add one when a journey
  needs it.
- The journeys' walker or report format, beyond one question.

## Open design questions

None. Whether the walk box's agent should reach the fake mailbox was open. The
review settled it: `gmail.track` and the Google command line do not go through
the connector's gate, so a setting in `box.json` would cover only part of it.

## Knowledge audits

No new concept for box agents.

## What will hold this after it ships

The gate and mailbox tests (moved), a test that sends one email through the real
`phone.ts --wait`, and the K-dentist walk itself.

## Implementation order

1. Track 1's move and gate check. 2. `mail:` in prepare and wait. 3. Track 3's
question. 4. K-dentist, walked once. 5. Track 4.

## Rollout shape

Development tooling only. No box data changes.
