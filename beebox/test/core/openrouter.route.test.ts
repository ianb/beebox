// # OpenRouter first, the service's own key otherwise
//
// `routeVia` (`src/core/openrouter.ts`) decides, for one workload, whether a
// request goes through OpenRouter or to the service's own provider. The rule is
// one sentence and these tests are the whole of it: **an OpenRouter key wins.**
//
// The same model at the same company answers on either route, so a search index
// built on one stays valid on the other. The service's own key is not even read
// when OpenRouter is taken: reading a key is logged as a use of it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { routeVia } from "../../src/core/openrouter.js";
import { grantSecret, setSecret } from "../../src/core/secrets/lifecycle.js";
import { boxSlug } from "../../src/lib/box-slug.js";
import { makeTmpBox } from "../helpers/test-helpers.js";

async function useTempStore() {
  const dir = await mkdtemp(join(tmpdir(), "bbx-secrets-"));
  process.env.BBX_SECRETS_FILE = join(dir, "secrets.json");
  return dir;
}

// ## With no key at all, there is no route
//
// A workload with neither credential is not broken — it is unconfigured, which is
// the state every caller here already handles by degrading (text-only search, the
// Claude scan backend, a CLI that says what to grant).
void test("A workload with neither credential is not broken — it is unconfigured, which...", async (t) => {
  await useTempStore();
  const box = await makeTmpBox();

  const nothing = await routeVia({ boxRoot: box.root, purpose: "embeddings", directKey: () => Promise.resolve(null) });
  t.check(nothing, null);
});

// ## The direct key alone routes direct
void test("The direct key alone routes direct", async (t) => {
  await useTempStore();
  const box = await makeTmpBox();

  const direct = await routeVia({ boxRoot: box.root, purpose: "embeddings", directKey: () => Promise.resolve("placeholder-openai-key") });
  t.check(direct, {
    via: "direct",
    apiKey: "placeholder-openai-key",
  });
});

// ## The OpenRouter key alone routes through OpenRouter
void test("The OpenRouter key alone routes through OpenRouter", async (t) => {
  await useTempStore();
  const box = await makeTmpBox();
  const slug = await boxSlug(box.root);

  await setSecret({ name: "openrouter", value: "placeholder-openrouter-key" });
  await grantSecret({ slug, name: "openrouter", access: "server" });

  const fallback = await routeVia({ boxRoot: box.root, purpose: "embeddings", directKey: () => Promise.resolve(null) });
  t.check(fallback, {
    via: "openrouter",
    apiKey: "placeholder-openrouter-key",
  });
});

// ## Both present: OpenRouter wins, and the direct key is not read
void test("Both present: OpenRouter wins, and the direct key is not read", async (t) => {
  await useTempStore();
  const box = await makeTmpBox();
  const slug = await boxSlug(box.root);

  await setSecret({ name: "openrouter", value: "placeholder-openrouter-key" });
  await grantSecret({ slug, name: "openrouter", access: "server" });

  let directReads = 0;
  const both = await routeVia({
    boxRoot: box.root,
    purpose: "embeddings",
    directKey: () => {
      directReads += 1;
      return Promise.resolve("placeholder-openai-key");
    },
  });
  t.check({ both, directReads }, { both: { via: "openrouter", apiKey: "placeholder-openrouter-key" }, directReads: 0 });
});

// ## An ungranted OpenRouter key is not a route
//
// Storing a secret on the machine is not granting it to a box, and there is no
// further arm to fall to — the box is simply unconfigured.
void test("Storing a secret on the machine is not granting it to a box, and there is no...", async (t) => {
  await useTempStore();
  const box = await makeTmpBox();

  await setSecret({ name: "openrouter", value: "placeholder-openrouter-key" });
  const ungranted = await routeVia({ boxRoot: box.root, purpose: "embeddings", directKey: () => Promise.resolve(null) });
  t.check(ungranted, null);
});

// There is no env-var arm and no legacy file: secret custody retired both for
// every provider key, so a credential introduced after that migration is
// store-only from the start rather than born with a deprecated path.
void test("There is no env-var arm and no legacy file:", async (t) => {
  await useTempStore();
  const box = await makeTmpBox();
  process.env.BBX_OPENROUTER_API_KEY = "placeholder-env-openrouter-key";

  const ignored = await routeVia({ boxRoot: box.root, purpose: "embeddings", directKey: () => Promise.resolve(null) });
  delete process.env.BBX_OPENROUTER_API_KEY;
  t.check(ignored, null);
});
