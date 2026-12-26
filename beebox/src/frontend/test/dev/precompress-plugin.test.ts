// # The precompress plugin writes beside the build's assets
//
// `vite build --outDir <absolute path>` failed with ENOENT: the plugin joined
// the absolute path onto the root.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { build } from "vite";
import { precompressPlugin } from "../../src/dev/precompress-plugin/plugin";

void test("compressed copies land in an absolute and in a relative outDir", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "precompress-root-"));
  const out = await mkdtemp(join(tmpdir(), "precompress-out-"));
  t.teardown(() => Promise.all([root, out].map((dir) => rm(dir, { recursive: true, force: true }))));
  await writeFile(join(root, "index.html"), '<script type="module" src="./main.js"></script>');
  await writeFile(join(root, "main.js"), 'document.title = "built";');
  const built = async (outDir: string) => {
    await build({ root, configFile: false, logLevel: "silent", plugins: [precompressPlugin()], build: { outDir, emptyOutDir: true, rollupOptions: { output: { entryFileNames: "assets/main.js" } } } });
    return (await readdir(join(out, "assets"))).toSorted();
  };
  t.check({ absolute: await built(out), relative: await built(relative(root, out)) }, {
    absolute: ["main.js", "main.js.br"],
    relative: ["main.js", "main.js.br"],
  });
});
