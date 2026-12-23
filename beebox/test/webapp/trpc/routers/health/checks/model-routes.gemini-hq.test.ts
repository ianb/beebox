// # Health: a box set to transcribe with Gemini needs the `gemini` key
//
// The `gemini` HQ service goes direct with the box's own `gemini` key
// (`src/core/transcription/dispatch/core.ts`); an OpenRouter key does not
// stand in. So `hqTranscriptionCheck` warns when the HQ service is Gemini and the
// key is missing, and `modelRoutesCheck` says the route is Gemini only.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hqTranscriptionCheck, modelRoutesCheck } from "../../../../../../src/webapp/trpc/routers/health/checks/model-routes.js";
import { updateTranscriptionConfig } from "../../../../../../src/core/transcription/dispatch/core.js";
import { grantSecret, setSecret } from "../../../../../../src/core/secrets/lifecycle.js";
import { boxSlug } from "../../../../../../src/lib/box-slug.js";
import { makeTmpBox } from "../../../../../helpers/test-helpers.js";

// ## Gemini HQ with only an OpenRouter key: the key check fails, the route line says why
void test("Gemini HQ with only an OpenRouter key: the key check fails, the route line says why", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  process.env.BBX_SECRETS_FILE = join(await mkdtemp(join(tmpdir(), "bbx-secrets-")), "secrets.json");
  const box = await makeTmpBox();
  await updateTranscriptionConfig(box.root, { hqService: "gemini" });
  await setSecret({ name: "openrouter", value: "sk-or-v1-placeholder-placeholder-placeholder-placeholder" });
  await grantSecret({ slug: await boxSlug(box.root), name: "openrouter", access: "server" });

  const check = await hqTranscriptionCheck(box.root);
  const routes = await modelRoutesCheck(box.root);
  t.check(
    { ok: check.ok, message: check.message, routeSaysGeminiOnly: routes[0]?.message.includes("HQ transcription (gemini) → Gemini only") },
    {
      ok: false,
      message: "No key for gemini, so voice messages from the browser are sent with the rough live text, or with no text when live text is off. Grant the \"gemini\" secret to this box, or choose another service",
      routeSaysGeminiOnly: true,
    },
  );
});

// ## Either key is enough for the default service
void test("The default service is usable with an OpenRouter key alone", async (t) => {
  process.env.BBX_SECRETS_FILE = join(await mkdtemp(join(tmpdir(), "bbx-secrets-")), "secrets.json");
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const before = await hqTranscriptionCheck(box.root);
  await setSecret({ name: "openrouter", value: "sk-or-v1-placeholder-placeholder-placeholder-placeholder" });
  await grantSecret({ slug: await boxSlug(box.root), name: "openrouter", access: "server" });
  const after = await hqTranscriptionCheck(box.root);
  t.check([before, after], [
    {
      name: "hq-transcription",
      ok: false,
      message: "No key for gpt-transcribe, so voice messages from the browser are sent with the rough live text, or with no text when live text is off. Grant the \"openai-thinking\" or \"openrouter\" secret to this box, or choose another service",
      severity: "warning",
    },
    { name: "hq-transcription", ok: true, message: "Voice messages are transcribed by gpt-transcribe", severity: "warning" },
  ]);
});
