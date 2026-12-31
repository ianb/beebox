// # Health: a box set to speak with Gemini needs the `openrouter` key
//
// `geminiKeyCheck` (`src/webapp/trpc/routers/health/checks/model-routes.ts`)
// reports whether Gemini is reachable. Audio questions work with either key.
// Speech runs only through OpenRouter (`src/core/tts/resolve.ts`), so a box whose
// voice backend is Gemini fails this check without that key, even with a
// Google one.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geminiKeyCheck, openAiKeyCheck } from "../../../../../../src/webapp/trpc/routers/health/checks/model-routes.js";
import { updateTtsConfig } from "../../../../../../src/core/tts/config.js";
import { grantSecret, setSecret } from "../../../../../../src/core/secrets/lifecycle.js";
import { boxSlug } from "../../../../../../src/lib/box-slug.js";
import type { TtsBackend } from "../../../../../../src/shared/tts-backends.js";
import { makeTmpBox } from "../../../../../helpers/test-helpers.js";

/** A fresh secret store and a box with the given voice backend and grants. */
async function boxWith({ backend, grants }: { backend: TtsBackend; grants: ("gemini" | "openrouter")[] }) {
  const dir = await mkdtemp(join(tmpdir(), "bbx-secrets-"));
  process.env.BBX_SECRETS_FILE = join(dir, "secrets.json");
  const box = await makeTmpBox();
  await updateTtsConfig(box.root, { backend });
  const values = { gemini: "AIza-placeholder-gemini-key", openrouter: "sk-or-v1-placeholder-placeholder-placeholder-placeholder" };
  for (const name of grants) {
    await setSecret({ name, value: values[name] });
    await grantSecret({ slug: await boxSlug(box.root), name, access: "server" });
  }
  return box;
}

// ## Gemini voice with only a Google key fails, naming the fix
void test("Gemini voice with only a Google key fails, naming the fix", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWith({ backend: "gemini", grants: ["gemini"] });
  const check = await geminiKeyCheck(box.root);
  t.check(({ ok: check.ok, message: check.message }), {
    ok: false,
    message: "TTS backend \"gemini\" but no OpenRouter key — chat speech will fail. Grant the \"openrouter\" secret to this box, or choose a different voice backend; a Gemini key does not stand in",
  });
});

// ## An OpenRouter key alone passes, whichever voice speaks
//
// It reaches Gemini speech, and is a working route for audio questions.
void test("An OpenRouter key alone passes, whichever voice speaks", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWith({ backend: "openai", grants: ["openrouter"] });
  const openai = await geminiKeyCheck(box.root);
  await updateTtsConfig(box.root, { backend: "gemini" });
  const gemini = await geminiKeyCheck(box.root);
  const passing = { ok: true, message: "No Gemini key — audio questions go through OpenRouter" };
  t.check([openai, gemini].map(({ ok, message }) => ({ ok, message })), [passing, passing]);
});

// ## The OpenAI key is asked for only when something uses it
//
// A box that speaks with Gemini has working speech without it, so a warning that
// "TTS will not work" would be false.
void test("The OpenAI key is asked for only when something uses it", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await boxWith({ backend: "gemini", grants: ["openrouter"] });
  const missing = (what: string) => [{
    name: "openai-api-key",
    ok: false,
    message: `OpenAI API key not found — ${what} will not work. Grant the "openai-thinking" secret to this box`,
    severity: "warning" as const,
  }];
  t.check(await openAiKeyCheck(box.root, { liveWhisper: false }), []);
  t.check(await openAiKeyCheck(box.root, { liveWhisper: true }), missing("Whisper transcription"));
  await updateTtsConfig(box.root, { backend: "openai" });
  t.check(await openAiKeyCheck(box.root, { liveWhisper: false }), missing("TTS"));
  t.check(await openAiKeyCheck(box.root, { liveWhisper: true }), missing("Whisper transcription and TTS"));
});
