/**
 * What a secret is spent on: the built-in half of "used for"
 * (`docs/secrets.md`, "What a secret is used for").
 *
 * A grant is a decision, and the question that comes back later is *what
 * breaks if I revoke this?* The reasons here are DERIVED FROM WHAT THE READERS
 * DO: every line below corresponds to a `resolveSecret` call site in this repo,
 * so the boxholder sees what the engine will actually spend the key on before
 * granting it, and afterwards can tell whether a grant still earns its keep.
 *
 * **Additive, not exclusive.** One key usually serves several purposes (an
 * OpenAI key does speech, transcription, and realtime), which is why every value
 * is a LIST.
 *
 * Two sources feed a display, kept apart rather than merged:
 *
 * - **built-in** (here) — what the engine's own readers do. Server-owned: an
 *   agent cannot add a line here, the same rule the probe registry runs on.
 * - **observed** (`entry.purposes`) — the distinct `purpose` labels real
 *   resolves actually passed, including a trick's `secrets.json` `reason`. This
 *   is the one that can contradict the registry: a secret nothing claims to use
 *   but something resolves hourly is worth a look.
 *
 * What a key is and why someone wanted it is the entry's `note`, one free-text
 * description. A separate list of declared reasons existed until 2026-12-18
 * and was removed (`plan:secrets-add-grant`, Track D): nothing read it.
 *
 * Keyed like the probe and format registries — exact name, or a `family/`
 * prefix for per-box instances — through the shared `name-match.ts` lookup.
 */

import { lookupByName } from "./name-match.js";

/**
 * What the engine's readers spend each secret on. Every entry is checkable
 * against a call site; nothing here is aspirational, and a name with no entry
 * has no built-in reasons rather than a guessed one.
 */
const builtinUses: Record<string, string[]> = {
  glm: [
    "agent turns on GLM models — chat, reactor jobs, and procedure steps (the Claude engine via Z.ai's endpoint)",
  ],
  mistral: [
    "audio transcription (Voxtral — recordings and live chat dictation)",
    "Mistral API calls from box views, through the server-side adapter",
  ],
  openai: [
    "embeddings for semantic and hybrid card search",
    "OpenAI API calls from box views, through the server-side adapter",
  ],
  "openai-thinking": [
    "speech generation for chat (text-to-speech)",
    "audio transcription (Whisper)",
    "minting short-lived realtime-transcription keys for the browser",
  ],
  gemini: [
    "answering questions about a voice recording (`bbx chat ask-about-audio`)",
    "describing scanned images, when scan import is set to the Gemini vision backend",
    "speech generation for chat, when the box's TTS backend is set to Gemini",
    "the Gemini Transcribe high-quality transcription pass, when the box's HQ service is set to it",
  ],
  deepgram: [
    "audio transcription of recordings",
    "minting short-lived transcription keys for the browser (the stored key is the management key and never leaves the server)",
  ],
  "turn-server": [
    "signing short-lived credentials for this host's own TURN relay (coturn) during calls in a chat; deploy renders coturn's config from the same value",
  ],
  "cloudflare-turn": [
    "minting short-lived relay (TURN) credentials for calls in a chat; the stored token never leaves the server",
  ],
  anthropic: [
    "Anthropic API calls from box views, through the server-side adapter (the agent itself uses subscription auth, not this key)",
  ],
  "claude-oauth-token": [
    "signing the box's Claude agent in — chat, reactor jobs, procedures and scan import on first-party models — in place of a `claude auth login` for the box's user",
  ],
  replicate: ["Replicate model calls from box views, through the server-side adapter"],
  openrouter: [
    "chat and agent turns on OpenRouter models the owner added in admin (never without that step) — the full conversation, sent to hosts your OpenRouter privacy settings allow",
    "choosing a conversation for Quick chat with TypeSafe Jev",
    "embeddings for semantic and hybrid card search, when the box has no OpenAI key",
    "answering questions about recordings, and describing scanned images when the Gemini scan backend is selected, when the box has no Gemini key",
    "the Whisper high-quality transcription pass, when the box has no OpenAI key",
    "the MAI-Transcribe high-quality transcription pass, which is reachable no other way",
    "OpenRouter API calls from box views, through the server-side adapter",
  ],
  "google-oauth-client-id": [
    "the Google OAuth application's identity — the consent flow and token refresh behind Gmail, Calendar, Drive and Google sign-in",
  ],
  "google-oauth-client-secret": [
    "the Google OAuth application's identity — the consent flow and token refresh behind Gmail, Calendar, Drive and Google sign-in",
  ],
};

/** The two sources, kept apart — see the module comment. */
export interface SecretUses {
  /** From this registry: what the engine's own readers do with the secret. */
  builtin: string[];
  /** From the entry's `purposes`: labels real resolves actually passed. */
  observed: string[];
}

/**
 * Every name the engine has a built-in reason for — the closed list the guide
 * registry must cover, and the one the add form offers. Family prefixes
 * (a name ending in `/`) are included; callers that want typeable names filter on
 * the trailing slash.
 */
export function builtinSecretNames(): string[] {
  return Object.keys(builtinUses);
}

/** The built-in reasons for a name, or an empty list. */
export function builtinSecretUses(name: string): string[] {
  return lookupByName(builtinUses, name)?.entry ?? [];
}

/** Everything known about what one secret is spent on. */
export function secretUsesFor(opts: { name: string; purposes?: string[] | undefined }): SecretUses {
  return { builtin: builtinSecretUses(opts.name), observed: opts.purposes ?? [] };
}

/**
 * Both sources as printable lines, for `bbx secrets status` and `list`. Each is
 * labelled rather than merged: "the engine does this" and "this actually
 * happened" are different claims.
 */
export function formatSecretUsesLines(uses: SecretUses): string[] {
  const lines: string[] = [];
  if (uses.builtin.length > 0) lines.push(`used for: ${uses.builtin.join("; ")}`);
  if (uses.observed.length > 0) lines.push(`observed: ${uses.observed.join(", ")}`);
  return lines;
}
