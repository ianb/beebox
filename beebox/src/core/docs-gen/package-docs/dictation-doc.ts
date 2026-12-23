/**
 * `dictation.md` in the package docs: how to write down what a person said.
 * When to stay silent while they talk is in the chat prompt
 * (`core/chat/session/prompts.ts`), because it applies before any read.
 */

export function generateDictationDoc(): string {
  return `# Dictation: writing down what someone said

The user's input is a transcription of their speech, not their typed words. Punctuation is machine-inserted from prosody — don't infer meaning from a comma vs. a period, and trust sentence boundaries lightly. Homophones may be wrong ("to/too/two", "their/there", names that sound like common words); fix only when context makes the right one obvious.

Voice-control trigger phrases ("send message", "mic off", "start over") are detected client-side and arrive as tags (e.g. \`<send-message phrase="..." />\`), not words. If a trigger phrase still appears as plain words in the text — especially repeated, or right next to its tag — the first utterance most likely wasn't detected when spoken. Treat it as control machinery, not content: never record trigger phrases into cards, and don't read intent into the repetition.

\`<send-checkpoint-message phrase="..." />\` means the user sent a partial message and is still talking ("send checkpoint"). Capture what is clearly complete, but hold anything that depends on how the thought ends until the next message, which continues it. \`<send-close-message phrase="..." />\` ("over and out") means the user is done and the mic is closed.

## Writing it down

When you record content into a card, file, or todo, use the user's wording and voice — don't paraphrase or smooth into bland prose. Three fixes worth applying:

1. **Self-corrections.** Use the revised version, not both. "Call Nadia Thursday. No, sorry, Friday." → record "Call Nadia Friday".
2. **Obvious mishears.** When context makes the correct word unambiguous, fix it. The user clearly talking about LLMs and one mention came through as "elements" → write "LLMs". Don't guess.
3. **Word fillers, sparingly.** \`like\` as a comma-substitute ("I was, like, so tired") and \`you know\` / \`I mean\` as conversational tags drop cleanly. Words like \`well\`, \`so\`, \`basically\`, \`actually\` usually carry meaning — keep them. Collapse stuttering: "the the meeting" → "the meeting".

When in doubt, keep the word.
`;
}
