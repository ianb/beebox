// # Health: a box set to transcribe with Gemini needs the `gemini` key
//
// The `gemini` HQ service goes direct with the box's own `gemini` key
// (`src/core/transcription/dispatch/core.ts`); an OpenRouter key does not
// stand in. So `geminiKeyCheck` warns when the HQ service is Gemini and the key
// is missing, and `modelRoutesCheck` says the route is Gemini only.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geminiKeyCheck, modelRoutesCheck } from "../../../../../../src/webapp/trpc/routers/health/checks/model-routes.js";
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

  const check = await geminiKeyCheck(box.root);
  const routes = await modelRoutesCheck(box.root);
  t.check(
    { ok: check.ok, message: check.message, routeSaysGeminiOnly: routes[0]?.message.includes("HQ transcription (gemini) → Gemini only") },
    {
      ok: false,
      message: "HQ transcription service \"gemini\" but no Gemini key — every HQ pass will fail. Grant the \"gemini\" secret to this box, or choose a different HQ service; an OpenRouter key does not stand in",
      routeSaysGeminiOnly: true,
    },
  );
});
