---
title: "The box repeats an email's date even when the weekday and the date disagree"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: journey K-dentist, 2026-12-23
---

An appointment email said "Saturday 27 December". The 27th was a Sunday. The box
filed it, put the appointment on the person's page, and asked "How should I handle
it?" with "this Saturday, 27 December" stated as fact. It agreed the date was
impossible only when the person pointed it out.

A person who trusts the box goes on the wrong day. Seen once; an earlier
August run with a similar email did catch it, so it varies.

Possible fix: when triage writes a date from a message, compare the weekday with the
date, and if they disagree say so in the question. A knowledge audit can hold it.
Evidence: [report](../../beebox/test/user-stories/journeys/K-dentist/reports/2026-12-23.md), row 2.

## Changed 2026-12-26

The instructions for every unattended job (`beebox/src/core/reactor/prompts.ts`) now say
to check a weekday against its date, and to name a mismatch wherever the date is written.

The effect is not proved. A small model given a made-up email with the same mistake
named the mismatch in its question 11 times of 12 without the instruction, and 12 of 12
with it. The next K-dentist walk is the real check.
