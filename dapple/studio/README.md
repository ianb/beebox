# Codapple music studio

From the Dapple repository root, use Node 24 with Dapple's dependencies installed.

```sh
node studio/serve.mjs
```

Open [the studio](http://127.0.0.1:5318/) in desktop Chrome. The server listens on this Mac's loopback interface only. Start playback with a click or Space. Use headphones for microphone work. The server bundles the TypeScript on startup, so restart it after changing source. Agent replies load while the music plays.

## First rehearsal

1. Choose **Hear the turn**. Bars 6–8 repeat with a delayed top note on the minor chord. Choose **Alternate** to compare successive passes of A and B. The playhead always points into the eight-bar score. Drag across bars for another loop. Click a bar to jump. Lead-in adds one bar before the selected focus where available.
2. Select Strings, Bass or Drums. Move Full mix toward Solo to attenuate the other parts. You can still play the strings over the result. A and B change future attacks, so a ringing sound can finish across a switch.
3. Sweep across the five strings or play A S D F G. Each bar puts a new voicing under your fingers. Select electric piano, kalimba or marimba for live playing. On a MIDI keyboard, middle C through E play the five strings, then the pattern repeats. Note-on velocity changes strength. The modulation wheel (CC 1) moves the foreground slider.
4. **Record take** or R starts a four-beat count-in when stopped or punches into the current pass while playing. The backing continues. Play your hand movement. Finish or let the loop wrap. Bars with strikes replace their written strings in a new B take, with other bars inherited from the original. Choose takes from the variation menu. A always returns to the original.
5. **Mark** or M saves the current place immediately. Add an explanation now or use Annotate on an empty mark later. The flag and note replay with context. A mark early after a wrap remembers the preceding bar. The timestamp doesn't try to compensate for reaction time.
6. **Tap** or T attaches an audible rhythm to a note. Tap five times in less than a bar, save the note and choose **Trace strings**. The five intervals from the first tap determine the five attacks in the marked chord, low to high. This creates another take. **Draw** records one freehand gesture per note with its times and musical positions, leaving its meaning up to you.
7. **Talk** pauses for dictation. Click Stop to resume and insert a local transcript in the draft. **Sing** leaves the music running. It records up to 30 seconds and shows a rough single-pitch contour. You can listen before saving. The contour is a hint, especially with backing leakage, slides or noisy input. It doesn't automatically produce a score. Use Enter to save a note, Shift+Enter for a line break.

## Local sessions

Takes, marks and sent notes live in the ignored directory `studio/.local/`. There is one work and one session per directory. Use a single writing window. A stale save reports a conflict. Export JSON before reloading if that happens. Export includes musical events, notes, references to clips, timing and contour data. The original clip bytes stay in the session folder. Copy the whole folder if you need the recordings. Recording a take saves musical events rather than a rendered mix.

Talk requires FFmpeg, whisper-cli and a local English model at `~/.cache/whisper/ggml-small.en.bin` or the path in `STUDIO_MODEL`. It uses temporary local audio, deleted after processing. Singing uses the browser recorder. A saved clip is stored locally as a separate audio file. Speech recognition is local. Sending a note to Codex uses your signed-in Codex account. The server and agent CLI accept the same `STUDIO_DIR` override for an independent work session. The HTTP port can be set with `PORT`.

## Automatic replies

The studio server runs a Codex turn when you send text, taps, a stroke or a singing clip. Each studio directory has its own conversation, separate from the terminal that started it. The first turn creates a thread and subsequent turns use its ID with `codex exec resume`. The CLI must be installed and signed in. The server sends the score, recent conversation, current note and gesture measurements, including any pitch contour. The audio file stays local. Bare flags and saved takes don't trigger turns.

The saved journal is the queue. The server reads pending notes in order, and stores the thread, handled note keys and replies together in `codex.json`. Existing notes are treated as history when first enabling this feature. If a turn fails, check the server output and click Retry. Pending notes also resume after a server restart. Avoid running two servers on the same session directory.

Codex can reply with a passage or propose a new B mix by changing the strength, timing and pitch of existing attacks. A proposal never changes playback until selected. The button below each reply plays the indicated bars. Use **Alternate** for A/B. Run `STUDIO_AGENT=manual node studio/serve.mjs` for the original manual workflow, including offline use. Start with a fresh directory for a new conversation.

## Working with an external agent

The producer can ask an agent in this checkout to read the studio notes. The agent can read the local journal, inspect the score, and send a listening demonstration back to the studio. Each new mark, annotation or recorded take can advance the version.

```sh
node studio/agent.mjs read
node studio/agent.mjs wait 3
```

The second command waits for a version newer than 3. Omit the version to wait for the next save. The full session JSON includes the current score and editions at the last save. Note anchors include beat, pass, part and version name. Score beats and lanes start at zero. An anchor's from and to are zero-based bar boundaries, with to excluded. Reply ranges below are **one-based, inclusive** like the bar labels.

A text reply can point to an existing version. Run this only when you intend to add a reply.

```sh
echo '{"text":"Compare the last chord against the original.","from":6,"to":8,"variation":"Hand sweep"}' | node studio/agent.mjs reply
```

For a new musical proposal, send a complete edition with a unique name beginning with `Mix `. This example softens only offbeat hi-hats. The server never evaluates agent-authored JavaScript sent in a message. Generate the data in a trusted checkout.

```sh
node --input-type=module <<'JS' | node studio/agent.mjs reply
import {compose} from "./studio/score.ts"
const edition = compose(false)
edition.name = "Mix Light hats"
for (const hit of edition.hits) {
  if (hit.part === "Drums" && hit.lane === 2 && hit.beat % 1 !== 0) hit.velocity *= 0.35
}
console.log(JSON.stringify({text:"Listen to the offbeats. The downbeats stay put.", from:2, to:3, edition}))
JS
```

The browser checks the local reply file every three seconds. A new mix appears as a variation and a playable note. Nothing changes in the current performance until you choose to listen. The score display follows the edition's events. The eight chord labels and live string voicings still come from [score.ts](score.ts), so this first studio is set up for arrangements of Evening Tide.

## Checks

```sh
pnpm exec tsc -p studio
node --test studio/check.mjs
sh src/headless/with-gpu.sh node studio/browser-check.mjs
```

The browser check uses Chrome, Playwright Core from the sibling Codapple checkout, a temporary session, port 5349 and fake microphone input. It exercises the local transcription path and needs the speech dependencies above. It checks a signal at the master bus, layout widths, a sweep and recording, A/B, mark and gesture persistence, traced taps, external revision playback, microphone clip persistence and dictation pause/resume. Real instrument feel, hardware latency, mobile Safari, microphone quality and physical MIDI still need hands-on testing.

The optional live check, `sh src/headless/with-gpu.sh node studio/live-agent-check.mjs`, sends two synthetic notes through a temporary studio using the configured Codex account. It checks for a playable reply in Chrome and continuation on the same thread. The ordinary browser check uses manual mode.
