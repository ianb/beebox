// # A malformed client-secret reply is reported without the secret
//
// `openaiRealtimeKey` mints a short-lived client secret. When the reply had
// the secret but no expiry, the raw body went to the server log and to the
// browser's error message. Both now name the fields that came back, which is
// what a changed reply shape needs, and never their values.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { trpcContext } from "../../../helpers/trpc-context.js";
import { consoleLines } from "../../../helpers/console-lines.js";
import { grantSecret, setSecret } from "../../../../src/core/secrets/lifecycle.js";
import { boxSlug } from "../../../../src/lib/box-slug.js";
import { errorMessage } from "../../../../src/shared/error-guards.js";
import { transcriptionRouter } from "../../../../src/webapp/trpc/routers/transcription.js";

/** Ask for a key when the provider answers `body`: the error the browser gets, and the log lines. */
async function mint(t: Test, body: string) {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await setSecret({ name: "openai-thinking", value: "placeholder-openai-key" });
  await grantSecret({ slug: await boxSlug(box.root), name: "openai-thinking", access: "server" });
  t.intercept(globalThis, "fetch", { value: async () => new Response(body) });
  const errors = consoleLines(t, "error");
  const caller = transcriptionRouter.createCaller(trpcContext({ boxRoot: box.root }));
  const message = await caller.openaiRealtimeKey().then(() => "minted", errorMessage);
  return { message, errors: errors() };
}

void test("a reply with a secret and no expiry names its fields only", async (t) => {
  t.check(await mint(t, JSON.stringify({ client_secret: { value: "placeholder-minted-secret" } })), {
    message: "OpenAI client_secrets response missing value/expires_at; fields: client_secret, value",
    errors: ["[openaiRealtimeKey] missing value/expires_at in response; fields: client_secret, value"],
  });
});

// 36 characters: the length of the cut-off body below.
void test("a reply cut off after the secret gives its length only", async (t) => {
  t.check(await mint(t, '{"value":"placeholder-minted-secret"'), {
    message: "OpenAI client_secrets response: non-JSON body (status 200, 36 characters)",
    errors: ["[openaiRealtimeKey] non-JSON body (status 200, 36 characters)"],
  });
});
