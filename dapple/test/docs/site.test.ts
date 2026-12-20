import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tmpDir } from "../helpers.js";
import { dappleRoot, read } from "./tea-members.js";

test("the site publishes readable guides with working local links and a discovery file", async (t) => {
  const source = new URL("site/docs.ts", dappleRoot);
  if (!existsSync(source)) return t.skip("Bee Box omits the public site");
  const site: unknown = await import(source.href);
  assert.ok(typeof site === "object" && site !== null && "writeDocs" in site && typeof site.writeDocs === "function");
  const out = tmpDir();
  site.writeDocs(out);
  const dir = join(out, "docs");
  const pages = [...readdirSync(new URL("docs/", dappleRoot)).filter((f) => f.endsWith(".md")), "USING.md"];
  const pictures = readdirSync(new URL("docs/", dappleRoot)).filter((f) => f.endsWith(".jpg"));
  assert.deepEqual(readdirSync(dir).toSorted(), [...pages, ...pictures].toSorted());
  const index = readFileSync(join(out, "llms.txt"), "utf8");
  assert.doesNotMatch(index, /AGENTS\.md/u);
  assert.match(index, /^# Dapple\n\n> /u, "llmstxt.org: a title, then a summary");
  assert.match(index, /read https:\/\/dappledraw\.dev\/docs\/start\.md whole/u);
  assert.match(index, /node_modules\/@ianb\/dapple\/docs\/start\.md/u, "an installed package's own docs come first");
  assert.equal([...index.matchAll(/\]\(([^)\s]+)\)/gu)].filter((m) => !(m[1] ?? "").startsWith("https://")).length, 0, "every llms.txt link is a full URL");
  for (const name of pages) {
    assert.ok(index.includes(`https://dappledraw.dev/docs/${name}): `), `missing link or description for ${name}`);
    const page = readFileSync(join(dir, name), "utf8");
    assert.ok(page.length > 100);
    const prose = page.replaceAll(/```[\s\S]*?```|`[^`]*`/gu, "");
    for (const [, href = ""] of prose.matchAll(/\]\(([^)\s]+)\)/gu)) {
      if (href.startsWith("#")) continue;
      assert.match(href, /^https:\/\//u, `${name}: ${href} is not a full URL`);
      const local = /^https:\/\/dappledraw\.dev\/docs\/([^#]+)/u.exec(href)?.[1];
      if (href.startsWith("https://dappledraw.dev/docs/")) assert.ok(local !== undefined && (pages.includes(local) || pictures.includes(local)), `${name} links to ${href}`);
    }
  }
  assert.match(read("site/html.ts"), /href="docs\/start.md"/u);
  assert.match(read("site/html.ts"), /href="llms.txt"/u);
});
