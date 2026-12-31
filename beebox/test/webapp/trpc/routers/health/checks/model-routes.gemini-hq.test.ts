// # Health: which key makes the after-recording transcript, and which route it takes
//
// `hqTranscriptionCheck` warns when no key reaches the chosen service, and
// `modelRoutesCheck` names the route of each service on a box that holds an
// OpenRouter key: OpenRouter wherever it can serve the model
// (`src/core/openrouter.ts`), even when the box also holds the provider's own key.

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

// ## With both keys the routes read OpenRouter; Voxtral stays on Mistral
void test("With both keys the routes read OpenRouter; Voxtral stays on Mistral", async (t) => {
  process.env.BBX_SECRETS_FILE = join(await mkdtemp(join(tmpdir(), "bbx-secrets-")), "secrets.json");
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const slug = await boxSlug(box.root);
  const none = await modelRoutesCheck(box.root);
  for (const name of ["openrouter", "openai", "openai-thinking", "gemini"]) {
    await setSecret({ name, value: `placeholder-${name}-key` });
    await grantSecret({ slug, name, access: "server" });
  }
  const message = async () => (await modelRoutesCheck(box.root)).map((check) => check.message);
  const byDefault = await message();
  await updateTranscriptionConfig(box.root, { hqService: "voxtral" });
  t.check({ none, byDefault, voxtral: await message() }, {
    none: [],
    byDefault: [
      "OpenRouter key present; semantic search → OpenRouter, audio questions → OpenRouter, HQ transcription (gpt-transcribe) → OpenRouter, speech (openai) → its own provider only; OpenRouter does not stand in",
    ],
    voxtral: [
      "OpenRouter key present; semantic search → OpenRouter, audio questions → OpenRouter, HQ transcription (voxtral) → Mistral only; OpenRouter cannot serve Voxtral, speech (openai) → its own provider only; OpenRouter does not stand in",
    ],
  });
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
      message: "No key for gpt-transcribe, so voice messages from the browser are sent with the rough live text, or with no text when live text is off. Grant the \"openrouter\" or \"openai-thinking\" secret to this box, or choose another service",
      severity: "warning",
    },
    { name: "hq-transcription", ok: true, message: "Voice messages are transcribed by gpt-transcribe", severity: "warning" },
  ]);
});
