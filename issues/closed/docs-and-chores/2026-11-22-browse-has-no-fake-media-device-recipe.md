---
title: "The browse skill has no tested recipe for a browser with fake media devices"
workstream: retrospective
area: browse
labels: [browse, media]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261122-015955
resolution: implemented
---

**Closed (implemented, 2026-12-07):** Recipe from a tested dictation-keys session (dictation-keys/20261207T050319Z-implemented.md) added to .claude/skills/browse/references/commands.md, section Fake microphone, by retrospective 20261207-025811.

Work on recording, live speech-to-text, or presence needs a browser whose
microphone and camera are fake devices. The browse skill
(`.claude/skills/browse/SKILL.md`, `references/commands.md`) names no Chrome
flags for fake media, says nothing about keeping them across daemon restarts,
and gives no Chrome-for-Testing path. Sessions launch real Chrome instead,
which raises macOS permission prompts, or pass flags by hand each time.
`research/browser-live-stt/README.md:73` records one trap: `start()` with no
track ignores the fake-device flags and opens the real microphone, even
headless.

The fix is a tested recipe, so it needs a session that can run it: launch
`bin/browse` with fake audio (a fixed WAV file), confirm no prompt appears,
and record the commands in the browse command reference.

Evidence (coding-feedback entries):

- `chat-presence/20261112T232140Z-implemented.md`
- `chat-presence/20261113T030740Z-implemented.md`
- `activity-triggers/20261114T222337Z-review-adjudicated.md`
- `browser-live-text-option/20261119T171431Z-implemented.md` — launching real
  Chrome from the research harness triggered macOS prompts; asks for a
  documented Chrome-for-Testing path with fake audio.
