/**
 * Health checks that have to ask "which route?" rather than "which key?".
 *
 * Both live here for the same reason: a service's own provider key always wins
 * and OpenRouter is the fallback (`core/openrouter.ts`), so a check that looks
 * for one named credential reports a working box as broken. `modelRoutesCheck`
 * makes the routing visible; `geminiKeyCheck` asks whether the model is
 * reachable at all.
 */

import { GEMINI_SECRET_NAME } from "../../../../../core/gemini-key.js";
import { OPENAI_THINKING_SECRET_NAME } from "../../../../../core/openai-thinking-key.js";
import { OPENROUTER_SECRET_NAME } from "../../../../../core/openrouter.js";
import { OPENAI_SECRET_NAME } from "../../../../../core/search/embeddings-key.js";
import { secretIsResolvable } from "../../../../../core/secrets/resolve.js";
import { hqRoutesThroughOpenRouter, isMaiHqService, loadTranscriptionConfig } from "../../../../../core/transcription/dispatch/core.js";
import { loadTtsConfig } from "../../../../../core/tts/config.js";
import { serviceCapabilities } from "../../../../../core/model-capabilities.js";
import type { HealthCheck } from "../router.js";

/**
 * Can the box make the transcript a voice message is sent with? Without it the
 * message goes out with the rough live text, if there is any, and nothing else says so. This is
 * what the box can do: a recent iPhone may make the transcript itself, no key
 * needed.
 */
export async function hqTranscriptionCheck(boxRoot: string): Promise<HealthCheck> {
  const { hqService } = await loadTranscriptionConfig(boxRoot);
  const { usable, needs } = (await serviceCapabilities(boxRoot)).hq[hqService];
  const keys = needs.map((name) => `"${name}"`).join(" or ");
  return {
    name: "hq-transcription",
    ok: usable,
    message: usable
      ? `Voice messages are transcribed by ${hqService}`
      : `No key for ${hqService}, so voice messages from the browser are sent with the rough live text, or with no text when live text is off. Grant the ${keys} secret to this box, or choose another service`,
    severity: "warning",
  };
}

/**
 * Which route each OpenRouter-capable service is on right now — the visible
 * half of a switch that otherwise happens silently in code
 * (`core/openrouter.ts`). Reported only when the box actually holds an
 * OpenRouter key: with no key there is nothing to disambiguate, and a line
 * saying every service is direct would be noise on every other box.
 *
 * Always `ok` — this states a fact, it does not judge one. Whether a service
 * can reach its model at all is the individual key checks' business. Returns a
 * list so the caller can splice in nothing at all on a box with no OpenRouter
 * key, where every service is direct and the line would be noise.
 */
export async function modelRoutesCheck(boxRoot: string): Promise<HealthCheck[]> {
  if (!(await hasServerKey(boxRoot, OPENROUTER_SECRET_NAME))) return [];

  const hqService = (await loadTranscriptionConfig(boxRoot)).hqService;
  const hasGemini = await hasServerKey(boxRoot, GEMINI_SECRET_NAME);

  // Each route: does the service's own provider key exist?
  const routes: Array<[string, boolean]> = [
    ["semantic search", await hasServerKey(boxRoot, OPENAI_SECRET_NAME)],
    ["audio questions", hasGemini],
  ];
  const lines: string[] = [];
  // Four different truths about HQ transcription, and conflating them would
  // mislead: MAI runs ONLY on OpenRouter, Voxtral only on Mistral, Gemini only
  // on its own key, and the OpenAI models genuinely fall back.
  if (hqService === "gemini") {
    lines.push(`HQ transcription (${hqService}) → Gemini only; OpenRouter does not stand in`);
  } else if (hqService === "gpt-diarized") {
    lines.push(`HQ transcription (${hqService}) → OpenAI only; OpenRouter does not stand in`);
  } else if (isMaiHqService(hqService)) {
    lines.push(`HQ transcription (${hqService}) → OpenRouter only; MAI is reachable no other way`);
  } else if (hqRoutesThroughOpenRouter(hqService)) {
    routes.push([`HQ transcription (${hqService})`, await hasServerKey(boxRoot, OPENAI_THINKING_SECRET_NAME)]);
  } else {
    lines.push(`HQ transcription (${hqService}) → Mistral only; OpenRouter cannot serve Voxtral`);
  }
  // TODO(env-migration): long-tail feature-gate var, direct read per src/lib/env.ts.
  if (process.env["BBX_SCAN_VISION"] === "gemini") routes.push(["scan vision", hasGemini]);
  // Speech is a chosen backend, not a fallback: neither backend routes
  // through OpenRouter, so this states the fact rather than which key won.
  const ttsBackend = (await loadTtsConfig(boxRoot)).backend;
  lines.push(`speech (${ttsBackend}) → its own provider only; OpenRouter does not stand in`);

  lines.unshift(...routes.map(([label, direct]) => `${label} → ${direct ? "its own provider" : "OpenRouter"}`));
  return [
    {
      name: "model-routes",
      ok: true,
      message: `OpenRouter key present; ${lines.join(", ")}`,
      severity: "warning",
    },
  ];
}

/**
 * Gemini reachability — the model behind audio questions (ask-about-audio),
 * Gemini speech when the box's TTS backend is set to it, and scan-import's
 * opt-in Gemini backend (`BBX_SCAN_VISION=gemini`; scan-import defaults to the
 * Claude backend, which needs no extra key).
 *
 * This asks whether the model is REACHABLE, not whether one particular
 * credential exists, because the callers do the same: with no `gemini` key
 * audio questions and scan vision fall through to OpenRouter
 * (`core/openrouter.ts`). Reporting "audio questions will not work" on a box
 * that answers them perfectly well would be a check that lies. Speech is the
 * exception: it takes the `gemini` key or nothing (`core/tts/resolve.ts`), so
 * a box set to speak with Gemini and holding no `gemini` key fails here. (HQ
 * transcription with Gemini needs it too; `hqTranscriptionCheck` covers that.)
 * `model-routes` says which way the rest is reached.
 */
export async function geminiKeyCheck(boxRoot: string): Promise<HealthCheck> {
  const direct = await hasServerKey(boxRoot, GEMINI_SECRET_NAME);
  if (!direct && (await loadTtsConfig(boxRoot)).backend === "gemini") {
    return {
      name: "gemini-api-key",
      ok: false,
      message: 'TTS backend "gemini" but no Gemini key — chat speech will fail. Grant the "gemini" secret '
        + "to this box, or choose a different voice backend; an OpenRouter key does not stand in",
      severity: "warning",
    };
  }
  // The same preference as `routeVia`: the direct key, else OpenRouter.
  const route = direct ? "direct" : (await hasServerKey(boxRoot, OPENROUTER_SECRET_NAME)) ? "openrouter" : null;
  // TODO(env-migration): long-tail feature-gate var, direct read per src/lib/env.ts.
  const geminiSelected = process.env["BBX_SCAN_VISION"] === "gemini";
  const message =
    route !== null
      ? route === "direct"
        ? "Gemini API key configured"
        : "No Gemini key — audio questions and the Gemini scan backend go through OpenRouter"
      : geminiSelected
        ? 'BBX_SCAN_VISION=gemini but no key reaches the model — scan-import will fail. Grant the "gemini" or "openrouter" secret to this box'
        : 'No key reaches Gemini (optional) — audio questions will not work; scan-import uses the Claude backend by default. Grant the "gemini" or "openrouter" secret to change that';
  return {
    name: "gemini-api-key",
    ok: route !== null || !geminiSelected,
    message,
    severity: "warning",
  };
}

/**
 * Does this box hold a usable server-access grant for `name`? A presence
 * check: it reads no value and writes no access-log line.
 */
function hasServerKey(boxRoot: string, name: string): Promise<boolean> {
  return secretIsResolvable({ boxRoot, name, access: "server" });
}
