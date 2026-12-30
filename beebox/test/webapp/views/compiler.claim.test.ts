// # The claim of a view that does not load
//
// A view claims card types with `rendersCardTypes`. When an edit breaks it, it
// keeps the claim, so its cards show the error. The last version that loaded
// decides; a server that never saw one reads the source text.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { makeTmpBox } from "../../helpers/test-helpers.js";
import { getViewMeta, listViews } from "../../../src/webapp/views/compiler/compile.js";
import { readLiteralListExport } from "../../../src/webapp/views/compiler/claim.js";

const BROKEN_BODY = "export default function V() { return <div; }\n";
const WORKING_BODY = "export default function V() { return <div>ok</div>; }\n";

void test("only a plain list of string literals is read from source", (t) => {
  const read = (source: string) => readLiteralListExport(source, "rendersCardTypes");
  t.check(read(`export const name = "x";\nexport const rendersCardTypes: string[] = [\n  "recipe",\n  'menu',\n];\n${BROKEN_BODY}`), ["recipe", "menu"]);
  t.check(read("export const rendersCardTypes = [];"), []);
  t.check(read('  export const rendersCardTypes = ["recipe"] as const;'), ["recipe"]);
  // A computed or half-written list is not guessed at.
  t.check(read('export const rendersCardTypes = [RECIPE, "menu"];'), null);
  t.check(read('export const rendersCardTypes = ["recipe", "me];'), null);
  t.check(read('export const rendersCardTypes = ["recipe"].slice(1);'), null);
  t.check(read('export const rendersCardTypes = ["recipe"]\n  .slice(1);'), null);
  t.check(read('export const rendersCardTypes = ["recipe"]\nexport const x = 1;'), ["recipe"]);
  t.check(read('// export const rendersCardTypes = ["recipe"];'), null);
  t.end();
});

void test("a view keeps its claim while it is broken", async (t) => {
  const box = await makeTmpBox({ deps: true });
  t.teardown(() => box.cleanup());
  await mkdir(join(box.root, "src", "views"), { recursive: true });
  await mkdir(join(box.root, "src", "lib"), { recursive: true });
  const claimOf = async (file: string, source: string) => {
    const viewPath = join(box.root, "src", "views", file);
    await writeFile(viewPath, source);
    const { rendersCardTypes, modes, loadError, metadataError } = await getViewMeta(viewPath);
    return { rendersCardTypes, modes, problem: loadError ?? metadataError };
  };

  // Never seen working: the source text says.
  t.check(await claimOf("fresh.tsx", `export const modes = ["page", "strip"];\nexport const rendersCardTypes = ["gauge"];\n${BROKEN_BODY}`), {
    rendersCardTypes: ["gauge"], modes: ["page", "strip"], problem: any(String).includes("ERROR"),
  });

  // Seen working: a computed claim is kept, and a broken edit takes no new cards.
  const computed = 'export const rendersCardTypes = ["rec" + "ipe"];\n';
  t.check(await claimOf("recipe.tsx", computed + WORKING_BODY), { rendersCardTypes: ["recipe"], modes: ["page"], problem: undefined });
  t.check(await claimOf("recipe.tsx", `export const rendersCardTypes = ["note"];\n${BROKEN_BODY}`), {
    rendersCardTypes: ["recipe"], modes: ["page"], problem: any(String).includes("ERROR"),
  });

  // A throw on import and a bad export keep it too.
  t.check(await claimOf("recipe.tsx", `${computed}throw new Error("no window here");\n${WORKING_BODY}`), {
    rendersCardTypes: ["recipe"], modes: ["page"], problem: "Error: no window here",
  });
  t.check(await claimOf("recipe.tsx", `${computed}export const layout = "wide";\n${WORKING_BODY}`), {
    rendersCardTypes: ["recipe"], modes: ["page"], problem: any(String).includes("layout: "),
  });

  // The trial mark is read from the source as it is now, and the title is kept.
  const viewPath = join(box.root, "src", "views", "recipe.tsx");
  const trialOf = async (source: string) => {
    await writeFile(viewPath, source);
    const { name, trial } = await getViewMeta(viewPath);
    return { name, trial };
  };
  const named = `${computed}export const name = "Recipe steps";\n`;
  t.check(await trialOf(named + WORKING_BODY), { name: "Recipe steps", trial: false });
  t.check(await trialOf(`${named}export const trial = true;\n${BROKEN_BODY}`), { name: "Recipe steps", trial: true });
  t.check(await trialOf(`${named}export const trial = true;\n${WORKING_BODY}`), { name: "Recipe steps", trial: true });
  t.check(await trialOf(`${named}export const trial = false;\n${BROKEN_BODY}`), { name: "Recipe steps", trial: false });

  // A deleted view leaves no claim to a later file of the same name.
  await rm(join(box.root, "src", "views", "recipe.tsx"));
  await listViews(box.root);
  t.check(await claimOf("recipe.tsx", `export const rendersCardTypes = ["menu"];\n${BROKEN_BODY}`), {
    rendersCardTypes: ["menu"], modes: ["page"], problem: any(String).includes("ERROR"),
  });

  // The same when the whole directory went.
  await rm(join(box.root, "src", "views"), { recursive: true });
  t.check(await listViews(box.root), []);
  await mkdir(join(box.root, "src", "views"));
  t.check(await claimOf("recipe.tsx", `export const rendersCardTypes = ["recipe"];\n${BROKEN_BODY}`), {
    rendersCardTypes: ["recipe"], modes: ["page"], problem: any(String).includes("ERROR"),
  });

  // A module that hangs on import would freeze the page, so it gets no cards.
  t.check(await claimOf("hangs.tsx", `export const rendersCardTypes = ["recipe"];\nwhile (true) {}\n${WORKING_BODY}`), {
    rendersCardTypes: [], modes: ["page"], problem: undefined,
  });

  // Fixing only an imported file is seen, though the view's own source is unchanged.
  const helper = join(box.root, "src", "lib", "unit.ts");
  const importing = `import { unit } from "../lib/unit.ts";\nexport const rendersCardTypes = [unit];\n${WORKING_BODY}`;
  await writeFile(helper, "export const unit = ;\n");
  t.check(await claimOf("unit.tsx", importing), { rendersCardTypes: [], modes: ["page"], problem: any(String).includes("ERROR") });
  await writeFile(helper, 'export const unit = "gram";\n');
  t.check(await claimOf("unit.tsx", importing), { rendersCardTypes: ["gram"], modes: ["page"], problem: undefined });
});
