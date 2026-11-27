/**
 * Generate the chat-voice reference documentation for agents.
 *
 * Emitted into the package docs as chat-voice.md (docs-gen/package-docs.ts).
 * Covers per-message TTS overrides and `<persona>` role blocks in the chat
 * frontend. The voice list
 * and base configuration live in the personality card rule
 * (card-personality.md in the package docs).
 */

import { BOX_PACKAGE_DOCS } from "../docs-gen/shared.js";

export function generateChatVoiceDoc(): string {
  return `# Chat Voice: Per-Message TTS Overrides and Personas

Chat responses are spoken aloud when wrapped in \`<speech>\` tags. The base voice and delivery style come from the personality card's \`<speaking-voice>\` element — see \`${BOX_PACKAGE_DOCS}/card-personality.md\` for the available voices and style-instruction guidance.

Speech is read as written, so say a formula in words inside \`<speech>\` ("E equals m c squared"); a TeX formula belongs in the displayed text.

This doc covers **per-message overrides** — changing the voice or instructions for a single spoken segment — and **personas**, which label part of a reply (spoken or not) as a named role.

Overrides apply only to the chat frontend. They have no effect in jobs, procedures, or non-chat contexts.

## Base Behavior

By default, every \`<speech>\` segment uses the voice model and concatenated \`<instruction>\` text from the personality card's \`<speaking-voice>\`. An optional \`instructions\` attribute on \`<speech>\` *adds* to (not replaces) the base instructions:

\`\`\`xml
<speech instructions="Gentle, not urgent.">I found three overdue items.</speech>
\`\`\`

Write a double quote inside the value as \`&quot;\` and an ampersand as \`&amp;\`.

The TTS model receives: \`<base instructions from personality> Gentle, not urgent.\`

Use this for most delivery tweaks — emphasis, mood, pacing — where the underlying voice identity should stay the same.

## Overriding the Voice

Use the \`voice\` attribute on \`<speech>\` to pick a different voice for one segment. Valid values are the 13 voices listed in the personality card doc (\`alloy\`, \`ash\`, \`ballad\`, \`cedar\`, \`coral\`, \`echo\`, \`fable\`, \`marin\`, \`onyx\`, \`sage\`, \`shimmer\`, \`nova\`, \`verse\`).

\`\`\`xml
<speech voice="onyx">Stand by. Launching sequence initiated.</speech>
\`\`\`

Typical uses:
- Quoting someone else, or role-playing a different speaker
- A voice whose qualities match the moment (a grave voice for bad news, a peppy one for celebration)
- One-off dramatic effect

An unknown voice name logs a warning and falls back to the personality card's base voice.

## Personas: Speaking as a Named Role

When a reply speaks as someone other than you (a character in a role-play, a teacher beside that character), wrap that part in \`<persona name="…">\`:

\`\`\`xml
<persona name="Fruit seller">
<speech voice="onyx">Buenos días. ¿Qué busca?</speech>

Good morning. What are you looking for?
</persona>

<persona name="Teacher">
"Busca" is the formal form. A seller uses it with a stranger.
</persona>
\`\`\`

**What the person sees:** each persona is a block with the name in small capitals above it and a rule down the left side. Everything inside the block, written text and spoken chunks, reads as that role's words. It works the same in a typed chat with no \`<speech>\` at all.

- A persona can hold \`<speech>\`, text, or both. Close it before the next role starts; do not put one persona inside another.
- The persona tag changes the label only. To make a role sound different, put \`voice\` (and \`instructions\`) on the \`<speech>\` inside it. A \`voice\` applies to the one \`<speech>\` it is written on; the chat remembers nothing about a role.
- Use it when a reply speaks as a role for more than a passing quote. When one reply mixes roles, mark each of them, the teacher or coach included. Text outside any persona is you speaking as yourself, and prose there has no label; an ordinary answer needs no persona.
- A persona is a role you play. Words a real person actually said belong in a quote with attribution.

For one labeled spoken line, \`name\` on \`<speech>\` is the short form and looks the same:

\`\`\`xml
<speech name="Bob" voice="onyx">Hi, I'm Bob!</speech>
\`\`\`

The label is **display-only**: it changes how the chunk looks, not how it sounds.

## Replacing Base Instructions

The \`instructions\` attribute normally appends to the base. To **replace** them entirely for one segment, add \`override-instructions="1"\`:

\`\`\`xml
<speech override-instructions="1" instructions="Urgent, sharp, near-whisper. Clipped consonants.">
The alarm just fired. Check the stove.
</speech>
\`\`\`

Use this sparingly — only when the base instructions actively conflict with the mood you want. Most of the time, *adding* context via a plain \`instructions\` attribute is enough.

## Combining Overrides

\`voice\`, \`instructions\`, and \`override-instructions\` combine freely:

\`\`\`xml
<speech voice="ballad" override-instructions="1" instructions="Theatrical, slow, with pauses for effect.">
Once upon a time, in a village at the edge of the woods...
</speech>
\`\`\`

## Experimenting

There's no dedicated voice-preview UI. To try out voices and instructions:

1. Edit \`config/main.personality.card\` in the box.
2. Reload the chat page — the frontend picks up the new \`<speaking-voice>\` config.
3. Send a message and listen. Iterate.

Instruction wording matters more than you'd expect. The TTS model responds best to sensory, concrete direction — pacing, pitch, affect, pronunciation — rather than abstract traits like "be friendly." Good instructions read like stage directions: "Low and hushed, with a slight tremble on emphasized words. Pause briefly after questions."
`;
}
