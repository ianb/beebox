/**
 * OpenRouter as the FIRST route for the box's optional model-backed services
 * (`issues/closed/exploration/2026-08-31-openrouter-optional-services-consolidation.md`).
 *
 * The product shape is one secret and no configuration: grant a box an
 * `openrouter` key and the services that can run through OpenRouter simply do.
 * There is no base-URL setting, and no per-service provider field — the switch
 * happens here, in code.
 *
 * **The one exception is chat and agent models** (`core/openrouter-chat.ts`).
 * A granted key runs none of them: the owner must also add each model in
 * admin, because a chat turn on an agent loop bills per use at a scale these
 * cents-per-call services never reach, and the box must not start spending
 * that way because a key happens to exist (boxholder, 2026-09-19).
 *
 * **Precedence: OpenRouter wins** (boxholder, 2026-12-31; before that a
 * service's own key did). One account and one bill is the point, so a box with
 * both keys uses OpenRouter, and the provider's own key serves only a box with
 * no OpenRouter key. The request reaches the same company either way
 * ({@link openRouterProvider}). Measured 2026-12-31 on both routes: identical
 * embedding vectors (an index built on one stays valid on the other), the same
 * Whisper and GPT Transcribe text, and no added delay. GPT Transcribe reports
 * no language through OpenRouter.
 *
 * There is no retry on the other route: a failed OpenRouter request fails.
 *
 * **What CANNOT come here, and why**, so the next reader does not re-derive it:
 *
 * - **OpenAI text-to-speech.** OpenRouter carries no OpenAI TTS model at all.
 *   Gemini speech is the opposite: OpenRouter is its only route
 *   (`core/tts/resolve.ts`).
 * - **The three realtime dictation paths.** OpenRouter has no websocket or
 *   realtime surface — the words do not appear in its OpenAPI document.
 * - **Deepgram batch transcription.** The model is there, but OpenRouter's
 *   normalized word shape has no confidence field, and per-word confidence is
 *   the reason that backend exists.
 * - **Voxtral HQ transcription.** Measured 2026-09-06:
 *   `mistralai/voxtral-mini-transcribe` refuses `verbose_json` through
 *   OpenRouter and cannot diarize at all, so `voxtral-diarized` would lose the
 *   only thing it is for. `transcription/openrouter.ts` carries the evidence.
 * - **The non-HQ batch transcription path.** It can carry a context-bias `prompt`,
 *   which this route does not pass on. The HQ path passes none, so the HQ path can route.
 */

import { resolveSecret, secretIsResolvable } from "./secrets/resolve.js";

/** The store name this key lives under. */
export const OPENROUTER_SECRET_NAME = "openrouter";

/** Every OpenRouter endpoint hangs off this; nothing configures it. */
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/**
 * The `provider` block sent with every OpenRouter request we make.
 *
 * An aggregator does not have to mean an unknown egress path. OpenRouter takes
 * routing preferences per request, so the box states its posture in code rather
 * than depending on an account-level toggle nobody can see from here, and the
 * rule is one sentence: **route to the company the direct path would have
 * reached.** `only` names that provider and `allow_fallbacks: false` means a
 * request fails rather than quietly landing somewhere else. OpenRouter is
 * standing in for a credential and a bill here — not shopping for a cheaper
 * host — so the request going to OpenAI, Google, or Mistral exactly as it does
 * today is the property worth keeping. For embeddings it is more than a
 * posture: the same model served by a different host is not a promise of the
 * same vectors, and our index assumes one embedder.
 *
 * `data_collection: "deny"` refuses any provider that may train on the content.
 *
 * **`zdr: true` is deliberately NOT set.** Checked 2026-09-06: the only
 * zero-retention endpoint for `openai/text-embedding-3-small` is Azure, not
 * OpenAI, and `openai/whisper-1` has no ZDR endpoint at all — so asking for it
 * would either break the request or force the exact host switch the pin exists
 * to prevent. Going direct to OpenAI today carries that provider's ordinary
 * retention too; demanding better of the OpenRouter route than of the route it
 * replaces would buy nothing and cost the feature.
 */
export function openRouterProvider(only: string): {
  only: string[];
  allow_fallbacks: false;
  data_collection: "deny";
} {
  return { only: [only], allow_fallbacks: false, data_collection: "deny" };
}

/**
 * Where a workload's request is going, and with which credential. `via` exists
 * so health output and error messages can name the route the boxholder is
 * actually on — "semantic search is using OpenRouter" is the visible half of a
 * switch that otherwise happens silently.
 */
export interface ModelRoute {
  via: "direct" | "openrouter";
  apiKey: string;
}

/**
 * The box's OpenRouter key, or null when it has none.
 *
 * The machine store's `openrouter` entry at `server` access, and nothing else.
 * No legacy file arm and no env var: secret custody retired both for every
 * other provider key (`plan:secret-custody`), and this
 * credential is new enough that giving it a fallback would be inventing a
 * deprecated path rather than keeping one alive.
 */
export async function getOpenRouterKey(
  boxRoot: string | undefined,
  read: { purpose: string; observe?: boolean | undefined },
): Promise<string | null> {
  if (boxRoot !== undefined) {
    const resolved = await resolveSecret({
      boxRoot,
      name: OPENROUTER_SECRET_NAME,
      purpose: read.purpose,
      access: "server",
      ...(read.observe !== undefined && { observe: read.observe }),
    });
    if (resolved.ok) {
      if (resolved.value.suspect) {
        console.warn("[openrouter] the stored OpenRouter key last failed a probe — it may be expired.");
      }
      return resolved.value.value;
    }
  }
  return null;
}

/**
 * Does this box have a usable OpenRouter key right now? A non-spending
 * presence check (no value read, no access-log line, store metadata unmoved) backing the
 * chat picker's added-model rows. The spawn
 * re-checks and refuses — the picker is a courtesy, the refusal is the gate.
 */
export async function openRouterKeyUsable(boxRoot: string): Promise<boolean> {
  return secretIsResolvable({ boxRoot, name: OPENROUTER_SECRET_NAME, access: "server" });
}

/**
 * Pick the route for one workload: OpenRouter if the box has that key,
 * otherwise the service's own provider key, otherwise null (the service stays
 * unconfigured, which is what every caller here already handles).
 *
 * `directKey` is a reader rather than a key, because each workload's own key
 * has its own resolver, and because reading a key is logged as a use: it is
 * called only when the direct route is the one taken.
 */
export async function routeVia(opts: {
  boxRoot: string | undefined;
  purpose: string;
  directKey: () => Promise<string | null>;
  observe?: boolean | undefined;
}): Promise<ModelRoute | null> {
  const key = await getOpenRouterKey(opts.boxRoot, {
    purpose: opts.purpose,
    ...(opts.observe !== undefined && { observe: opts.observe }),
  });
  if (key !== null) return { via: "openrouter", apiKey: key };
  const directKey = await opts.directKey();
  return directKey === null ? null : { via: "direct", apiKey: directKey };
}
