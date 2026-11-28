import { ESLint, RuleTester } from "eslint";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import plugin, { teaImportRestriction } from "../../src/eslint/plugin.js";

const tester = new RuleTester({
  languageOptions: { ecmaVersion: "latest", sourceType: "module" },
});

describe("tea/no-module-state", () => {
  it("allows const, but bans top-level let/var", () => {
    tester.run("no-module-state", plugin.rules["no-module-state"], {
      valid: [
        "const CENTER = 250;",
        "const make = () => ({ n: 0 });",
        "function update(model) { let local = 1; return { ...model, local }; }",
        "export function init() { let x = 0; return { x }; }",
      ],
      invalid: [
        { code: "let count = 0;", errors: [{ messageId: "moduleState", data: { kind: "let" } }] },
        { code: "var flag = true;", errors: [{ messageId: "moduleState", data: { kind: "var" } }] },
      ],
    });
  });
});

describe("tea/no-model-mutation", () => {
  it("allows reads and spreads, bans mutation of model.…", () => {
    tester.run("no-model-mutation", plugin.rules["no-model-mutation"], {
      valid: [
        "function update(model) { return { ...model, x: 1 }; }",
        "const next = model.items.map((i) => i);",
        "const y = model.a.b;",
        "other.push(1);",
        "const arr = [...model.items]; arr.push(1);",
      ],
      invalid: [
        { code: "model.x = 1;", errors: [{ messageId: "mutation" }] },
        { code: "model.a.b = 2;", errors: [{ messageId: "mutation" }] },
        { code: "model.items[0] = 3;", errors: [{ messageId: "mutation" }] },
        { code: "model.items.push(1);", errors: [{ messageId: "mutation" }] },
        { code: "model.items.splice(0, 1);", errors: [{ messageId: "mutation" }] },
        { code: "model.set.add(1);", errors: [{ messageId: "mutation" }] },
        { code: "delete model.x;", errors: [{ messageId: "mutation" }] },
        { code: "model.n++;", errors: [{ messageId: "mutation" }] },
      ],
    });
  });
});

describe("tea/no-async-sketch", () => {
  it("bans async, await, .then, and new Promise", () => {
    tester.run("no-async-sketch", plugin.rules["no-async-sketch"], {
      valid: [
        "function update(model) { return model; }",
        "const draw = (v) => { v.circle(1, 2, 3); };",
      ],
      invalid: [
        { code: "async function f() {}", errors: [{ messageId: "async" }] },
        { code: "const g = async () => {};", errors: [{ messageId: "async" }] },
        { code: "await something;", errors: [{ messageId: "async" }] },
        { code: "promise.then(handle);", errors: [{ messageId: "async" }] },
        { code: "new Promise((resolve) => resolve());", errors: [{ messageId: "async" }] },
      ],
    });
  });
});

describe("tea/no-classes", () => {
  it("bans class declarations and expressions", () => {
    tester.run("no-classes", plugin.rules["no-classes"], {
      valid: ["const model = { mode: { type: 'idle' } };"],
      invalid: [
        { code: "class Planet {}", errors: [{ messageId: "noClass" }] },
        { code: "const C = class {};", errors: [{ messageId: "noClass" }] },
      ],
    });
  });
});

describe("teaImportRestriction", () => {
  it("allows the framework, its pure motion helpers, sibling tea helpers and sibling images, and nothing else", () => {
    // eslint-disable-next-line security/detect-non-literal-regexp -- the pattern is the plugin's own constant, the thing under test
    const banned = (spec: string): boolean => teaImportRestriction.patterns.some((p) => new RegExp(p.regex).test(spec));
    for (const ok of ["@ianbicking/canvas-loop", "@ianbicking/canvas-loop/motion", "./folk-tea.js", "./photo.png", "./sprite-sheet.v2.png", "./photo.webp", "./photo.avif", "./photo.jpg", "./photo.jpeg", "./IMG_1.JPG", "./a.PNG", "./a.WEBP", "./a.AVIF", "./a.JPEG"]) assert.equal(banned(ok), false, ok);
    for (const no of ["@ianbicking/canvas-loop/headless", "@ianbicking/canvas-loop/motion/x", "lodash", "node:fs", "../src/core/ease.js", "../photo.png", "./photo.png.ts", "./photo.gif", "./IMG_1.Jpg", "./a.Png"]) assert.equal(banned(no), true, no);
  });
});

describe("configs.recommended", () => {
  it("reports a Msg switch whose default: hides a missing case, through the package's own config", async () => {
    const fixture = fileURLToPath(new URL("fixtures/keys-tea.ts", import.meta.url));
    const eslint = new ESLint({ cwd: fileURLToPath(new URL("../../", import.meta.url)) });
    const whole = readFileSync(fixture, "utf8");
    const [clean] = await eslint.lintText(whole, { filePath: fixture });
    assert.deepEqual(clean?.messages, []);
    const hidden = whole.replace(/ {4}case "key":\n {6}return \{ down: msg\.phase === "down" \};\n/u, "").replace(/ {4}case "trigger":\n/u, '    case "trigger":\n    default:\n');
    assert.notEqual(hidden, whole);
    const [broken] = await eslint.lintText(hidden, { filePath: fixture });
    assert.deepEqual(broken?.messages.map((m) => m.ruleId), ["@typescript-eslint/switch-exhaustiveness-check"]);
  });
});
