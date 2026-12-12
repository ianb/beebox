// # The recipe context: fetched bytes and saved files
//
// `ctx.fetch` gives a recipe the body as text and as bytes; `ctx.saveFile`
// keeps the bytes under the store's `files/` by content hash and returns
// the ref a record lists in `files` (`src/core/sources/define/core.ts`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { z } from "zod";
import { runDefinition } from "../../../../src/core/sources/define/core.js";
import type { Transport } from "../../../../src/core/sources/define/fetch.js";
import { RunResultSchema } from "../../../../src/core/sources/result.js";

void test("a recipe saves a fetched image and lists it on the record", async (t) => {
  const filesDir = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-files-"));
  t.teardown(() => fs.rm(filesDir, { recursive: true, force: true }));
  // Bytes that are not valid UTF-8: `text` would not round-trip them.
  const image = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const transport: Transport = () => Promise.resolve(new Response(image, { headers: { "content-type": "image/jpeg" } }));
  const run = await runDefinition(
    {
      params: z.object({ url: z.string() }),
      async run(ctx) {
        const res = await ctx.fetch(ctx.params.url);
        if (!res.ok) return ctx.fail(res.failure);
        const file = await ctx.saveFile(res.bytes, "nest.jpg");
        return ctx.ok([{ id: "frame", data: { seen: true }, files: [file] }]);
      },
    },
    { request: { boxRoot: "/nowhere", source: "Nest", recipe: "nest", params: { url: "https://camera.example/nest.jpg" }, known: {}, http: {}, now: "2026-03-01T08:00:00.000Z", filesDir }, transport },
  );
  const result = RunResultSchema.parse(run.result);
  const record = result.kind === "ok" ? result.records[0] : undefined;
  const ref = record !== undefined && "files" in record ? record.files?.[0] : undefined;
  t.check(ref?.name, "nest.jpg");
  t.check([...(await fs.readFile(path.join(filesDir, `${ref?.hash ?? ""}.jpg`)))], [...image]);
});

// Many sites refuse a request that names no browser, so `ctx.fetch` sends an ordinary browser's user agent.
// A recipe that needs another one sends its own.
void test("ctx.fetch names an ordinary browser unless the recipe sends its own user agent", async (t) => {
  const sent: (string | undefined)[] = [];
  const transport: Transport = (_url, init) => {
    sent.push(init.headers["user-agent"] ?? init.headers["User-Agent"]);
    return Promise.resolve(new Response("ok"));
  };
  await runDefinition(
    {
      params: z.object({}),
      async run(ctx) {
        await ctx.fetch("https://one.example/");
        await ctx.fetch("https://two.example/", { headers: { "User-Agent": "garden-reader/1.0" } });
        return ctx.ok([]);
      },
    },
    { request: { boxRoot: "/nowhere", source: "Any", recipe: "any", params: {}, known: {}, http: {}, now: "2026-03-01T08:00:00.000Z", filesDir: "/nowhere/files" }, transport },
  );
  t.check(sent, ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36", "garden-reader/1.0"]);
});
