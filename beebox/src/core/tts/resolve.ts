/**
 * Turn a box's TTS config into a service that can actually speak, or say why
 * it cannot.
 *
 * **Neither backend has a fallback, and that is the whole subtlety here.** Each
 * one takes exactly one key, sent to exactly one host — unlike embeddings or
 * Whisper transcription, where `routeVia` picks between a direct arm and
 * OpenRouter. Using `routeVia` here was a real bug caught end-to-end: with no
 * `openai-thinking` key it happily returned the box's OpenRouter credential,
 * which `createOpenAiTts` then sent to `api.openai.com` for a 401.
 *
 * Gemini speech runs through OpenRouter. It went to Google directly from
 * 2026-10-04 to 2026-12-30, because OpenRouter was slow and could not carry
 * the personality card's speaking style. It now does both well
 * (`plan:tts-backend-selection`), and one key fewer is needed.
 */

import { getOpenAiThinkingKey } from "../openai-thinking-key.js";
import { getOpenRouterKey } from "../openrouter.js";
import { createTtsService, type TtsService } from "../../services/tts.js";
import type { TtsBackend } from "../../shared/tts-backends.js";
import { loadTtsConfig } from "./config.js";

/** No credential reaches the configured backend. Names the fix, not the symptom. */
export class TtsNotConfiguredError extends Error {
  constructor({ backend }: { backend: TtsBackend }) {
    super(
      backend === "gemini"
        ? 'TTS backend "gemini" runs through OpenRouter. Grant the "openrouter" secret to this box, '
          + "or choose a different TTS backend. A Google AI Studio key does not stand in."
        : 'TTS backend "openai" needs an OpenAI key — OpenRouter carries no OpenAI speech model, '
          + 'so it cannot stand in. Grant the "openai-thinking" secret to this box, or choose a '
          + "different TTS backend.",
    );
    this.name = "TtsNotConfiguredError";
  }
}

/** The one credential each backend accepts. */
async function credentialFor(backend: TtsBackend, boxRoot: string): Promise<string | null> {
  switch (backend) {
    case "openai":
      return getOpenAiThinkingKey(boxRoot, { observe: true });
    case "gemini":
      return getOpenRouterKey(boxRoot, { purpose: "speech", observe: true });
  }
}

export async function resolveTtsService(boxRoot: string): Promise<TtsService> {
  const { backend } = await loadTtsConfig(boxRoot);
  const apiKey = await credentialFor(backend, boxRoot);
  if (apiKey === null || apiKey === "") throw new TtsNotConfiguredError({ backend });
  return createTtsService({ backend, apiKey });
}
