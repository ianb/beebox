// # Which key speaks for each backend
//
// `resolveTtsService` (`src/core/tts/resolve.ts`) turns the box's chosen backend
// and its granted keys into a service. Each backend takes exactly one key. For
// Gemini that is the `openrouter` key; a Google AI Studio key does not stand in.
// No request is sent here.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveTtsService } from "../../../src/core/tts/resolve.js";
import { updateTtsConfig } from "../../../src/core/tts/config.js";
import { grantSecret, setSecret } from "../../../src/core/secrets/lifecycle.js";
import { boxSlug } from "../../../src/lib/box-slug.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

/** A fresh secret store and a box set to speak with Gemini, holding `grants`. */
async function geminiBox(grants: Array<"gemini" | "openrouter">) {
  const dir = await mkdtemp(join(tmpdir(), "bbx-secrets-"));
  process.env.BBX_SECRETS_FILE = join(dir, "secrets.json");
  const box = await makeTmpBox();
  await updateTtsConfig(box.root, { backend: "gemini" });
  const values = { gemini: "AIza-placeholder-gemini-key", openrouter: "sk-or-v1-placeholder-placeholder-placeholder-placeholder" };
  for (const name of grants) {
    await setSecret({ name, value: values[name] });
    await grantSecret({ slug: await boxSlug(box.root), name, access: "server" });
  }
  return box;
}

// ## The `openrouter` key speaks Gemini
void test("The `openrouter` key speaks Gemini", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await geminiBox(["openrouter"]);
  const tts = await resolveTtsService(box.root);
  t.check(({ backend: tts.backend, stylable: tts.stylable }), {
    backend: "gemini",
    stylable: true,
  });
});

// ## A Google key alone does not, and the error names the one that does
void test("A Google key alone does not speak Gemini", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await geminiBox(["gemini"]);
  await t.checkThrows(async () => (await resolveTtsService(box.root)), "TtsNotConfiguredError: TTS backend \"gemini\" runs through OpenRouter. Grant the \"openrouter\" secret to this box, or choose a different TTS backend. A Google AI Studio key does not stand in.");
});
