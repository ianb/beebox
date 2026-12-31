// # Why a secret exists: built-in and observed uses
//
// `src/core/secrets/uses.ts` answers "what breaks if I revoke this?" from two
// sources: the server-owned registry of what the engine's own readers do, and the
// `purpose` labels real resolves actually passed. Reference: `docs/secrets.md`, "Why a secret
// exists".
//
// Values below are obvious placeholders.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boxSecretStatus, grantSecret, setSecret } from "../../../src/core/secrets/lifecycle.js";
import { resolveSecret } from "../../../src/core/secrets/resolve.js";
import { loadSecretStore } from "../../../src/core/secrets/store.js";
import { builtinSecretUses, formatSecretUsesLines, secretUsesFor } from "../../../src/core/secrets/uses.js";
import { invariant } from "../../../src/shared/invariant.js";

async function useTempStore() {
  const dir = await mkdtemp(join(tmpdir(), "bbx-secret-uses-"));
  process.env.BBX_SECRETS_FILE = join(dir, "secrets.json");
  return dir;
}

// ## The built-in registry
//
// Each line is derived from a real `resolveSecret` call site, so the boxholder can
// see what the engine will spend a key on before granting it. Lookup is by exact
// store name, as in the probe and format registries.
void test("Each line is derived from a real resolveSecret call site, so the boxholder ca...", async (t) => {
  t.check(builtinSecretUses("openai-thinking"), [
    "speech generation for chat (text-to-speech)",
    "live and batch Whisper transcription, and labeling speakers with OpenAI's model",
    "the OpenAI high-quality transcription pass, when the box has no OpenRouter key",
    "minting short-lived realtime-transcription keys for the browser",
  ]);

  // A name the engine does not read has no built-in reasons — a guess would be
  // worse than silence:

  t.check(builtinSecretUses("weatherapi"), []);
});

// ## Observed purposes are recorded by real resolves
//
// `lastUsed` is stamped at most hourly, but a `purpose` label is written the first
// time it is seen — a trick that runs once would otherwise never show up. Seeing
// it again costs one lock-free read and no write.
void test("lastUsed is stamped at most hourly, but a purpose label is written the first...", async (t) => {
  t.teardown(async () => {
    try {
      await rm(dir, { recursive: true, force: true });
      await rm(boxDir, { recursive: true, force: true });
    } catch (error) {
      t.error(error);
    }
  });
  const dir = await useTempStore();
  const boxDir = await mkdtemp(join(tmpdir(), "demo-box-"));
  await setSecret({ name: "weatherapi", value: "placeholder-value-2" });
  await grantSecret({ slug: "demo-box", name: "weatherapi", access: "agent" });

  await resolveSecret({ boxRoot: boxDir, slug: "demo-box", name: "weatherapi", purpose: "forecast-trick", access: "agent" });
  await resolveSecret({ boxRoot: boxDir, slug: "demo-box", name: "weatherapi", purpose: "forecast-trick", access: "agent" });
  await resolveSecret({ boxRoot: boxDir, slug: "demo-box", name: "weatherapi", purpose: "umbrella-reminder", access: "agent" });
  const store = await loadSecretStore();
  t.check(store.ok ? store.value.secrets["weatherapi"]?.purposes : null, ["forecast-trick", "umbrella-reminder"]);

  // A refusal records nothing — only a real disclosure is a use:

  await resolveSecret({ boxRoot: boxDir, slug: "other-box", name: "weatherapi", purpose: "snooping", access: "agent" });
  const afterRefusal = await loadSecretStore();
  t.check(afterRefusal.ok ? afterRefusal.value.secrets["weatherapi"]?.purposes : null, ["forecast-trick", "umbrella-reminder"]);

  // Built-in and observed uses reach a display side by side, labelled — observed is
  // the one that can contradict the registry, which is why it is never merged into it:

  const status = await boxSecretStatus("demo-box");
  const [granted] = status.granted;
  invariant(granted, "the box holds a grant");
  t.check(formatSecretUsesLines(granted.uses), ["observed: forecast-trick, umbrella-reminder"]);
});

// ## An observed purpose is listed beside the built-in reasons
//
// The registry says what the engine's own readers do; observed purposes are the
// labels real resolves passed, kept apart from it.
void test("secretUsesFor keeps built-in and observed uses apart", async (t) => {
  t.check(secretUsesFor({ name: "mistral", purposes: ["transcription"] }), {
    builtin: [
      "audio transcription (Voxtral — recordings and live chat dictation)",
      "Mistral API calls from box views, through the server-side adapter",
    ],
    observed: ["transcription"],
  });
});
