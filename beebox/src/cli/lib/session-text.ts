/**
 * Session text helpers - classification of plumbing / compaction messages,
 * self-note parsing, speech-wrapper stripping, and snippet extraction. These
 * operate on the raw text of user-position messages and are shared by the
 * session scanners in `session.ts`. Split out to keep that file under the
 * line cap.
 */

import { stripChatAppTags } from "../../core/chat/features.js";
import { decodeXmlAttr } from "../../shared/self-note.js";
import { unwrapCardMessages } from "../../shared/card-message.js";

/** User messages that are internal Claude Code plumbing, not real user input */
const plumbingPatterns = [
  /^Tool loaded\.$/,
  /^Todos have been modified/,
];

export function isPlumbingMessage(text: string): boolean {
  const trimmed = text.trim();
  return plumbingPatterns.some((p) => p.test(trimmed));
}

/** Detect compaction summary messages injected by Claude Code after context compaction */
const COMPACTION_PREFIX = "This session is being continued from a previous conversation that ran out of context.";

export function isCompactionSummary(text: string): boolean {
  return text.trimStart().startsWith(COMPACTION_PREFIX);
}

/** The two lines Claude Code writes as the user when a session is compacted by command, as a condensed quiet chat is. */
export function isCompactCommand(text: string): boolean {
  return /^\s*(?:<command-name>\/compact<\/command-name>|<local-command-stdout>Compacted\b)/.test(text);
}

// Self-note parsing lives in `shared/self-note.ts` (shared with the frontend
// chat renderer). Re-exported here so callers of `cli/lib/session` — which
// itself re-exports from this module — keep their imports.
export { type SelfNoteInfo, parseSelfNote, parseSelfNotes, entrySelfNotes } from "../../shared/self-note.js";

/**
 * Strip voice-direction metadata and speech/typed tag shells from user text.
 * Used both for snippets in --list and for --dialogue-only rendering.
 */
export function stripSpeechWrappers(text: string): string {
  let out = text;
  // Drop legacy <instructions>...</instructions> voice-direction children (the
  // current form is an attribute, which the <speech> shell strip below removes)
  out = out.replace(/<instructions\b[^>]*>[\S\s]*?<\/instructions>/g, "");
  // Drop self-closing voice-keyword marker tags
  out = out.replace(/<(?:send-message|send-close-message|send-checkpoint-message|cancel-message|mic-off|erase-message)\b[^>]*\/>/g, "");
  // Drop the <chat-app …> snapshot tag prepended to every user message
  out = stripChatAppTags(out);
  // Drop <user-selection …>…</user-selection> whole: the inner text is a
  // quote from a document the user attached, not the user's own words, so a
  // snippet or husk title built from it would read as the document, not the
  // question asked about it.
  out = out.replace(/<user-selection\b[^>]*>[\S\s]*?<\/user-selection>/g, "");
  // Drop the trailing <attachments> block: `[file#N]: _tmp/…` lines are the
  // machine half of an attachment, not words the user typed — left in, a
  // chat's title became "…<attachments> [image#1]: _tmp/2026-…png".
  out = out.replace(/<attachments>[\S\s]*?<\/attachments>/g, "");
  // …and the tokens that anchored them: `[file#1]` in a title is the composer's
  // placemarker, not a word the user typed (either spelling, see
  // `shared/composer-tokens.ts`).
  out = out.replace(/\[(?:image|file|selection)#?\d+]/g, "");
  // A "Decide for me" handoff is the box's instruction to its agent; the chat
  // is named for the question handed off (`shared/delivered-user-message.ts`).
  out = out.replace(/<question-handoff\b[^>]*\btitle="([^"]*)"[^>]*>[\S\s]*?<\/question-handoff>/g,
    (_match, title: string) => `Decide for me: ${decodeXmlAttr(title)}`);
  // Unwrap outer human-input shells, keeping their text content.
  out = out.replace(/<\/?(?:speech|typed|external-input)\b[^>]*>/g, "");
  // Unwrap <unsure>word</unsure> low-confidence marks (Track 4,
  // plan:transcript-confidence) to the plain word — this reader
  // (retro, chat review, --dialogue-only) wants clean human text, not the
  // agent-facing marker.
  out = out.replace(/<\/?unsure\b[^>]*>/g, "");
  // A card button's press or an opener (plan:card-action-buttons) is the
  // person's message: keep its words, so a chat an opener started is titled by
  // the opener. Decoded last, so words such as "<typed>" survive the
  // tag stripping above.
  out = unwrapCardMessages(out);
  return out;
}

export function extractSnippet(text: string, maxLen?: number): string | null {
  maxLen = maxLen ?? 60;
  const cleaned = stripSpeechWrappers(text).replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.substring(0, maxLen - 1).trimEnd() + "…";
}
