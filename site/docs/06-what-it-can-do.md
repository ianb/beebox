---
description: "Bee Box capability areas, one line each, and the kinds of cards a box holds."
---
# What it can do

A **card** is one file with a structured header that gets checked against
its type; a **box** is the directory of them. One page per capability is in
[capabilities/index.md](capabilities/index.md).

## Capability areas

- [Gmail](capabilities/gmail.md): sync watched threads in, draft replies you send yourself.
- [Calendar](capabilities/calendar.md): two-way Google Calendar sync.
- [Drive](capabilities/drive.md): mirror Google Docs, Sheets, and folders both ways.
- [The web interface](capabilities/web-interface.md): dashboard, browser, questions, map, history, settings, and a display for each kind of card, on desktop and phone.
- [Chat](capabilities/chat.md): the central web conversation, with resumable threads.
- [Voice](capabilities/voice.md): dictation, transcription, and spoken replies.
- [Phone capture](capabilities/phone-capture.md): record, photograph, and upload from a phone.
- [Mac app](capabilities/mac-app.md): run a box on your Mac, and connect your Mac to boxes anywhere, sending them files from watched folders and Photos albums.
- [Triage](capabilities/triage.md): classify and file what arrives, with confidence levels.
- [Questions](capabilities/questions.md): the agent asks instead of guessing.
- [Schedules](capabilities/schedules.md): recurring runs and agent-set timers.
- [Website watching](capabilities/website-watching.md): the box reads a page or feed on a schedule with no agent running, and tells you when something you named appears or changes.
- [Notifications](capabilities/notifications.md): a badge, a quiet push, or a loud one when the box needs you, plus reminders and watches.
- [Procedures](capabilities/procedures.md): declarative multi-step workflows.
- [Dump it in now, shape it later](capabilities/shape-it-later.md): put things in before deciding their structure; what does not fit stays in your words and can be reshaped later.
- [It keeps itself coherent](capabilities/integrity.md): links parsed and checked, references rewritten on a move, cards validated at several layers, so the box stays navigable as it grows.
- [Provenance](capabilities/provenance.md): your exact words kept as quotes, and facts that point back at their source.
- [Views](capabilities/views.md): pages and displays the agent builds for a kind of card, so a collection becomes something to browse.
- [Courses](capabilities/courses.md): structured teaching material and per-learner progress (an optional add-on a box turns on).
- [Recipes](capabilities/recipes.md): scaling-aware cooking cards (an optional add-on a box turns on).
- [Publishing](capabilities/publishing.md): put a site built from box content on the public web, after you approve it.

## The kinds of things it holds

Every card type has a reference page in
[reference/cards/index.md](reference/cards/index.md).

- Inputs: image, audio, capture-session, upload-batch, file, pdf.
- Web material: webpage, extfile, commentary, tab-arrangement.
- Things you keep: record, doc, person, place, inventory, figure, todo-view, and recipe once the recipe add-on is on.
- Mail and messages: email-thread, email-message, email-outbound, feedback, and chat-thread (a read-only record of conversations from a messaging app that older boxes may still hold).
- Google material: gdoc, gsheet, gfolder, glink.
- Teaching the agent: briefing, guide, personality, landmark, question.
- Automation: procedure, procedure-run, scheduled-script, source (a website the box reads on a schedule), and the job cards the engine queues.
- Learning, once the courses add-on is on: course, concept-map, exposition-plan, lesson-plan, progress. Their reference pages live with the add-ons, not in the card index.
- The interface itself: dashboard, settings, browse, questions, landmarks, history, admin, view, nav.

A box can also define its own card types. See
[making it yours](13-making-it-yours.md).
