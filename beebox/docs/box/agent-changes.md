---
read-when: Something you remember fails, a note or procedure of yours disagrees with the docs, or before you say Bee Box cannot do something.
---

# What changed for box agents

This list started on 2026-11-01. Its first entries were gathered from the
month before that, so older changes are not here.

Newest first. Each line says what changed; the doc it names has the details.
If an entry and a note of yours disagree, check the current docs or command,
then fix what is out of date.

- 2026-12-07 (d624c6d51): New: `{% button %}` in a card body sends its words to the chat as the person's message; `action="log"` records a `pressed` activity instead. See `markdown.md`.
- 2026-12-06 (bfd1661a5): New: `bbx chat open <card> --why "<reason>"` shows a card beside the chat; `#heading` and `?viewState=` work. Anything but `shown`: link it instead.
- 2026-12-04 (1510042b5): New: canvas-loop figures draw pixel art with `ramp`, `rampShader` and `snapShader`, imported from `@ianbicking/canvas-loop/pixel`. See `canvas-loop-pixel-art.md`.
- 2026-11-30 (da248383f): New: a canvas-loop figure's fixed backdrop, such as a map's ground, is a `stills` export; `bbx figure stills <card>` builds its tiles after each edit. See `canvas-loop-stills.md`.
- 2026-11-30 (da248383f): `bbx figure run` keeps an image per `snapshot` frame (else the last), not every 30th; `--out` and `bbx figure diff` compare runs. `bbx browser` cannot draw figures. See `card-figure.md`.
- 2026-11-29 (560b0e628): New: a canvas-loop figure reads the date as `u.today`, not `Date`; `bbx figure run --date YYYY-MM-DD` sets it. See `card-figure.md`.
- 2026-11-28 (ca7c820a4): New: a canvas-loop figure draws `v.popup` (a Markdown card, with links) and `v.buttons` over the picture, anchored to a point. See `canvas-loop-html-layer.md`.
- 2026-11-27 (66535c862): A Google Doc with tabs syncs one file per tab under `attach/tabs/`, not one `.md`. A push that cannot go sets `sync_problem:` on the card. See the `drive` skill.
- 2026-11-27 (dda0d8ba1): canvas-loop `mousedown`, `mouseup`, `mousemove`, `mouseleave`, `keydown`, `keyup` are gone; use `pointer` and `key` with a `phase`. A figure exporting `gestures` gets `wheel` and `pinch`. See `canvas-loop-input-messages.md`.
- 2026-11-27 (f82d40fb6): New: `<persona name="…">` labels part of a chat reply, text or `<speech>`, as a named role, shown as a named block. `voice` stays on `<speech>`. See `chat-voice.md`.
- 2026-11-25 (46114008d): A sketch that reads keys must `export const keys` (`use`, `hint`), or none reach it in a page; it gets them once the person clicks or tabs in. See `canvas-loop.md`.
- 2026-11-23 (aa4f451b4): canvas-loop brushes `oil`, `acrylic` and `gouache` paint thick opaque strokes that drag color from beneath; `ink` with `opacityByPressure` draws a fading trail. See `canvas-loop-brush-strokes.md`.
- 2026-11-22 (d4c06d6f4): Every trick must `export const usage` (call form, arguments, what it writes) or its commit is rejected. `bbx trick <name> --help` prints it without running. See `tricks.md`.
- 2026-11-22 (de51ea288): HEIC photos from chat, capture, upload, share, and email arrive as WebP, so skip `sips`. A `.heic` file means conversion failed.
- 2026-11-22 (3b766ea07): Figures import values from `@ianbicking/canvas-loop/motion`, `/random`, `/geometry`, `/color`, `/creature`, and image files (`import photo from "./photo.png"`). The bare package stays type-only. See `canvas-loop-motion.md`.
- 2026-11-17 (43e6d9d8c): TeX math renders in chat, card bodies, and published pages: `$…$`, `$$…$$`, `\(…\)`, `\[…\]`, and `\ce{}` chemistry. A note saying otherwise is out of date. See `markdown.md`.
- 2026-11-16 (75b9ce200): canvas-loop `draw` returns its drawing; `v.ctx`, `v.cache`, `v.sprite`, `v.image`, `v.paperTexture` are gone. A figure showing "being updated" needs a rewrite until `bbx figure run` is clean. See `canvas-loop.md`.
- 2026-11-14 (c9951d645): Activity triggers: a function in `src/triggers/` watches the person in a view or figure; `bbx chat trigger arm` arms it. Its notice is the watcher's voice, not yours. See `triggers.md`.
- 2026-11-13 (057d9030a): `<card-activity>` is gone from the chat snapshot. `<activity entries="N" cards="M"/>` is a count; `bbx chat activity` lists the person's actions. See `views.md`.
- 2026-11-13 (6e657a83d): canvas-loop `v.circle` and `v.ellipse` take radii, so older figures draw them twice as big. `text` params give a typed box; `u.textBounds` measures in `update`. See `canvas-loop.md`.
- 2026-11-12 (d57ab0b4f): New: `bbx chat strip set <card>` docks a `tour` card, or a view listing `strip` in `modes`, across the person's page. Only when asked. See `conversation-strip.md`.
- 2026-11-12 (339551c2a): canvas-loop brushes vary color (`hueJitter`, `lightJitter`); presets `smudge` and `wet` move paint. Figures play sounds: `kind: "sample"` by name, `kind: "note"` by instrument. See `canvas-loop.md`.
- 2026-11-12 (5af9fc687): `bbx figure run <card>` renders a canvas-loop figure headlessly. Figures and views import shared code as `@/src/lib/…`; a view embeds a figure with `<CardRef cardRef=… embed />`. See `views.md`.
- 2026-11-10 (f92ece238): `bbx notify --target` takes `chat:new:<place directory>` (a new chat there) and `place:<place directory>` (its latest chat); the place needs its landmark card. See **REACHING_THE_BOXHOLDER**.
- 2026-11-09 (7e42666b9): `bbx view check` now runs effects and renders each card type, so views it passed before can fail. Views declare `checkStates`; `bbx view states <slug>` lists them. See `views.md`.
- 2026-11-09 (45413ab02): Chat links to a view take `?viewState=` (percent-encoded JSON) to move the open view. The keys come from the view's source. See `views.md`.
- 2026-11-08 (f233c3fdb): To see your own card or view, run `bbx browser open /views/<card path>`, then `bbx browser screenshot --card`. `bbx chat screenshot` shows only the person's screen. See **TOOLS**.
- 2026-11-01 (6a7be17bc): `bbx search` skips `_tmp/` and areas set in `_config/box.json`, so a miss may not mean absent. `--area all` includes them. See **SEARCHING**.
- 2026-11-01 (6a7be17bc): New: `bbx browser` for pages needing a login, `bbx webpage save`, `bbx pdf save`, and `bbx refs` to find what cites a card. See **TOOLS**.
- 2026-10-30 (4a541cf78): `scan-uploader` is gone. Photos albums and scans go through Bee Box Desktop, paired in Settings. See `phone-photos.md`.
- 2026-10-29 (53362e5ee): Each synced calendar is a `.calendar.card`. Write new events as `.ics` in its attach folder; a file directly in `_content/calendar/` is not pushed.
- 2026-10-27 (ca4699775): `bbx view test` is gone. Use `bbx view check`. See `bbx-commands.md`.
- 2026-10-20 (b28d11ae2): `bbx todos --now` replaces `--on-plate`, and `bbx query todos --group status` replaces `--group plate`. See `todos.md`.
- 2026-10-18 (7256fd038): The chat `<schedule>` tag is gone. `bbx remind --here 20m "..."` sets a check-in in this chat; `--in` and `--at` make a reminder that reaches the person.
- 2026-10-16 (0f0aa9e85): The `memo` card type is gone. Captured notes and voice notes are `.doc.card`.
- 2026-10-11 (1db131732): Telegram is gone: `bbx notify --channel telegram` is invalid. Channels are apns and web-push. See **REACHING_THE_BOXHOLDER**.
- 2026-10-10 (d117d8c79): `{% purpose %}`, `{% correction %}`, `{% image %}`, and `{% silence %}` are gone. Purpose is the briefing's `purpose:` field; captures link image cards.
- 2026-10-10 (d2ea7a94c): `recipe`, `course`, `lesson-plan`, `progress`, `concept-map`, and `exposition-plan` are plugin types. `bbx plugins list` shows state. See `schemas.md`.
- 2026-10-09 (55d385e3a): Box instruction files are `AGENTS.md`. `bbx validate` reports a `CLAUDE.md` in a converted box as an error.
- 2026-10-06 (6477c8377): A publication is a `.publication.card` with site files in its attach folder. `bbx pub prepare` takes the card path; `src/publications/` is gone. See `publishing.md`.
