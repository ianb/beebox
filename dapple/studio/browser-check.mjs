// Run through src/headless/with-gpu.sh. Uses the sibling Codapple checkout's Playwright.
import { compose } from "./score.ts";
import { chromium } from "../../codapple/node_modules/playwright-core/index.mjs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const dir = await mkdtemp(join(tmpdir(), "codapple-studio-test-"));
console.log(dir);
process.env.STUDIO_AGENT="manual";
process.env.PORT = "5349";
process.env.STUDIO_DIR = dir;
const { server } = await import("./serve.mjs");
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--disable-gpu", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1400, height: 910 } });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(String(e));
    console.log(e);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text());
  });
  await p.addInitScript(() => {
    window.AudioContext = class extends AudioContext {
      constructor(opts) {
        super(opts);
        const analyzer = this.createAnalyser();
        window.audio = this;
        window.starts = [];
        const create = this.createBufferSource.bind(this);
        this.createBufferSource = () => {
          const src = create(),
            start = src.start.bind(src);
          src.start = (...args) => {
            window.starts.push([args[0], this.currentTime, src.buffer.duration]);
            start(...args);
          };
          return src;
        };
        const silent = this.createGain();
        silent.gain.value = 0;
        analyzer.connect(silent).connect(this.destination);
        window.sample = () => {
          const b = new Float32Array(analyzer.fftSize);
          analyzer.getFloatTimeDomainData(b);
          return b.reduce((a, x) => Math.max(a, Math.abs(x)), 0);
        };
        const make = this.createDynamicsCompressor.bind(this);
        this.createDynamicsCompressor = () => {
          const c = make();
          c.connect(analyzer);
          return c;
        };
      }
    };
  });
  await p.goto("http://127.0.0.1:5349/");
  await p.waitForSelector("#strings button", { timeout: 5000 });
  const snap = async (name) => p.screenshot({ path: join(dir, name + ".png"), fullPage: true });
  await snap("desktop");
  await p.click("#help");
  await p.locator("summary").first().click();
  await snap("guide");
  await p.uncheck("#tips");
  await p.reload();
  await p.waitForSelector("#strings button");
  assert.equal(await p.isVisible("#mixTip"), false);
  await p.click("#help");
  await p.check("#tips");
  await p.keyboard.press("Escape");
  await p.click('[data-part="Drums"]');
  await p.locator("#focus").press("End");
  assert.match(await p.innerText("#mixTip"), /Drums only/);
  await p.locator("#focus").press("Home");
  await p.click('[data-part="Strings"]');
  for (const width of [320, 375, 430, 768, 970, 1024, 1211]) {
    await p.setViewportSize({ width, height: 800 });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(200);
  assert.equal(await p.isVisible("#barlabels small"), true);
  await snap("mobile");
  await p.locator("aside").screenshot({ path: join(dir, "aside.png") });
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.waitForTimeout(200);
  await snap("compact");
  await p.click(".listen");
  await p.waitForTimeout(670);
  console.log(
    await p.evaluate(() => ({
      state: audio.state,
      time: audio.currentTime,
      starts: window.starts.slice(0, 8),
      level: sample(),
      bar: document.querySelector("#counter").textContent,
    })),
  );
  await p.waitForFunction(() => window.sample() > 0.001, null, { timeout: 4000 });
  console.log("Output signal present");
  await p.click("#help");
  assert.equal(await p.getAttribute("#play", "aria-label"), "Pause");
  await p.keyboard.press("Escape");
  assert.match(await p.innerText("#loopTip"), /adds bar 5/);
  await p.click("#play");
  await p.fill("#tempo", "155");
  await p.locator("#tempo").press("Tab");
  const rect = await p.locator("#chart").boundingBox();
  const xy = (f) => [rect.x + rect.width * f, rect.y + 20];
  await p.mouse.move(...xy(0.64));
  await p.mouse.down();
  await p.mouse.move(...xy(0.82), { steps: 4 });
  await p.mouse.up();
  assert.equal(await p.innerText("#range"), "6–7");
  await p.click("#record");
  await p.waitForFunction(() => document.querySelector("#hint").innerText.startsWith("Recording"), null, {
    timeout: 5000,
  });
  const b = await p.locator("#strings").boundingBox();
  await p.mouse.move(b.x + 25, b.y + 55);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width - 20, b.y + 55, { steps: 12 });
  await p.mouse.up();
  await p.keyboard.press("g");
  await p.waitForFunction(() => document.querySelector("#takes").selectedIndex === 1, null, { timeout: 6500 });
  await p.click("#mark");
  await p.fill("textarea", "Let the top note hang");
  for (let i = 0; i < 5; i++) await p.click("#tap");
  await p.click("#draw");
  await p.locator("#surface").hover();
  await p.mouse.down();
  await p.mouse.move(1210, 610, { steps: 4 });
  await p.mouse.up();
  await p.click("#send");
  await p.waitForSelector(".user");
  await snap("take");
  await p.click("#alternate");
  await p.waitForSelector('[data-ed="A"].chosen', { timeout: 5500 });
  await p.reload();
  await p.waitForSelector(".user");
  const state = JSON.parse(await readFile(join(dir, "session.json"), "utf8"));
  assert.equal(state.takes[0].hits.length, 6);
  assert.equal(state.notes[0].text, "Let the top note hang");
  assert.equal(state.notes[0].mark, true);
  assert.equal(state.notes[0].taps.length, 5);
  assert.ok(state.notes[0].stroke.length > 2);
  await p.getByRole("button", { name: "Trace strings" }).click();
  assert.equal(await p.locator("#takes option:checked").textContent(), "Take 2");
  await p.waitForFunction(() => document.querySelector("#saved").textContent === "Saved on this Mac");
  const saved = JSON.parse(await readFile(join(dir, "session.json"), "utf8"));
  assert.equal(saved.takes.at(-1).hits.length, 5);
  const changed = compose(true);
  changed.name = "Mix Tester";
  changed.hits = changed.hits.filter((h) => h.part !== "Drums");
  await writeFile(
    join(dir, "replies.json"),
    JSON.stringify([{ from: 1, to: 3, text: "Test response", edition: changed, variation: changed.name }]),
  );
  await p.getByText("Test response").waitFor({ timeout: 5000 });
  await p.getByText("Mix Tester · Bars 1–3").click();
  assert.equal(await p.locator("#takes option:checked").textContent(), "Mix Tester");
  assert.equal(await p.innerText("#range"), "1–3");
  await p.click("#sing");
  await p.waitForSelector("#sing.active");
  await p.waitForTimeout(1350);
  await p.click("#sing");
  await p.waitForSelector("#clip audio");
  await p.click("#send");
  await p.waitForSelector(".user audio");
  await p.waitForFunction(() => document.querySelector("#saved").textContent === "Saved on this Mac");
  await p.reload();
  await p.locator(".user audio").evaluate((audio) => audio.play());
  await p.waitForFunction(() => document.querySelector(".user audio").currentTime > 0);
  await p.click("#play");
  await p.click("#talk");
  await p.waitForSelector("#talk.active");
  assert.equal(await p.getAttribute("#play", "aria-label"), "Play");
  await p.waitForTimeout(1200);
  const transcript = p.waitForResponse((r) => r.url().endsWith("/talk"), { timeout: 60000 });
  await p.click("#talk");
  const result = await transcript;
  console.log("Fake microphone to local speech status:", result.status());
  assert.equal(result.status(), 200);
  assert.equal(await p.getAttribute("#play", "aria-label"), "Pause");
  assert.deepEqual(errors, []);
  console.log("Checked score, transport, recording, comparison, notes, local agent reply and reload.");
} finally {
  await browser.close();
  server.close();
}
