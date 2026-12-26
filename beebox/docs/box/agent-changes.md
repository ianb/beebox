---
read-when: Something you remember fails, a note or procedure of yours disagrees with the docs, or before you say Bee Box cannot do something.
---

# What changed for box agents

This list holds the last 30 days. An older change is not here; the current
docs describe what is true now.

Newest first. Each line says what changed; the doc it names has the details.
If an entry and a note of yours disagree, check the current docs or command,
then fix what is out of date.

- 2026-12-23 (a895c4cca): Views and figures can no longer load scripts from other sites or use `eval`. Keep libraries in `src/lib/`. See `views.md` and `card-figure.md`.
- 2026-12-23 (a895c4cca): `bbx browser ask` is gone. Ask in chat with the link `[Open the web browser](box-browser:)`, then end your turn. See the `browser` skill.
- 2026-12-23 (a895c4cca): Gone: `bbx extfile` and `.extfile.card`; `bbx migrate-fields` (see `schemas.md`); `bbx dismiss`; `bbx finalize` (wakeups send output themselves).
- 2026-12-23 (fad1cfec5): Fixed: `bbx chat retranscribe --diarize` labels speakers with an OpenRouter or OpenAI key too, not only Mistral. See `bbx-commands.md`.
- 2026-12-23 (fad1cfec5): Narration mode and `narration-mode.md` are gone. Stay silent when a message asks for nothing. Before writing down dictation, read `dictation.md`.
- 2026-12-21 (1ffc91165): New: recipe plugin cards take `{% op %}` for a table layout and keep cooking progress. Older boxes: follow Migration in the plugin README (`bbx plugins list`). See `card-recipe.md`.
- 2026-12-21 (1ffc91165): Fixed: a box schema's `validate` issue at `warning` severity no longer blocks a commit.
- 2026-12-21 (8cba9db42): Web chat now takes attachments up to 1 GB, after asking the person. Only the iPhone app still stops at 50 MB.
- 2026-12-18 (53f6c01d0): `bbx secrets declare` needs `--access agent|server` (`agent`: code you write reads the key); `--use` and `bbx secrets describe` are gone. Saving a key now grants it. See `tricks.md`.
- 2026-12-17 (6d7f24cd1): `bbx source changes --after` takes the printed position, not a number. A record is gone after two missed reads; `bbx source run --accept-drop` confirms a real drop. See `sources.md`.
- 2026-12-16 (cb62fcd0f): New: in a composition, `{% editorial kind="edit" with="…" %}` wraps the person's words to propose a cut or rewording; they accept or decline. Never use `~~` for it.
- 2026-12-14 (690702d46): dapple has breaking changes: inputs go in `accepts`, `canvas` is `size`, `draw` gets `d`, not `v`. `bbx figure run` takes `--inputs` and `--ticks`; `bbx figure stills` is gone. Read `dapple.md`.
- 2026-12-12 (b181086a2): New: `bbx source create` sets up a scheduled, agent-free website watch that notifies on changes, for "tell me when…". It stays silent until `bbx source start`. See `sources.md`.
- 2026-12-09 (e4b356233): canvas-loop is now dapple: write `runtime: dapple`, import `@ianb/dapple`, theme with `--dapple-*` variables. The old names no longer work. See `dapple.md`.
- 2026-12-07 (d624c6d51): New: `{% button %}` in a card body sends its words to the chat as the person's message; `action="log"` records a `pressed` activity instead. See `markdown.md`.
- 2026-12-06 (bfd1661a5): New: `bbx chat open <card> --why "<reason>"` shows a card beside the chat; `#heading` and `?viewState=` work. Anything but `shown`: link it instead.
- 2026-12-04 (1510042b5): New: dapple figures draw pixel art with `ramp`, `rampShader` and `snapShader`, imported from `@ianb/dapple/pixel`. See `dapple-pixel-art.md`.
- 2026-11-30 (da248383f): `bbx figure run` keeps an image per `snapshot` frame (else the last), not every 30th; `--out` and `bbx figure diff` compare runs. `bbx browser` cannot draw figures. See `card-figure.md`.
- 2026-11-29 (560b0e628): New: a dapple figure reads the date as `u.clock.date` (declare `clock: "date"` in `accepts`), not `Date`; `bbx figure run --date YYYY-MM-DD` sets it. See `dapple-contract.md`.
- 2026-11-28 (ca7c820a4): New: a dapple figure draws `d.popup` (a Markdown card, with links) and `d.buttons` over the picture, anchored to a point. See `dapple-html-layer.md`.
- 2026-11-27 (66535c862): A Google Doc with tabs syncs one file per tab under `attach/tabs/`, not one `.md`. A push that cannot go sets `sync_problem:` on the card. See the `drive` skill.
- 2026-11-27 (dda0d8ba1): dapple `mousedown`, `mouseup`, `mousemove`, `mouseleave`, `keydown`, `keyup` are gone; use `pointer` and `key` with a `phase`. `wheel: true` and `pinch: true` in `accepts` get those messages. See `dapple-input-messages.md`.
- 2026-11-27 (f82d40fb6): New: `<persona name="…">` labels part of a chat reply, text or `<speech>`, as a named role, shown as a named block. `voice` stays on `<speech>`. See `chat-voice.md`.
