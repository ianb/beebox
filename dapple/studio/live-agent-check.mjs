// Explicit opt-in integration check. Makes two real Codex turns with synthetic notes.
import { chromium } from "../../codapple/node_modules/playwright-core/index.mjs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { readAgent } from "./codex.mjs";
const dir = await mkdtemp(join(tmpdir(), "studio-live-"));
process.env.STUDIO_DIR = dir;
process.env.PORT = "5363";
process.env.STUDIO_AGENT = "codex";
const { server } = await import("./serve.mjs");
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-gpu"] });
try {
  const p = await browser.newPage();
  p.on("pageerror", console.error);
  await p.goto("http://127.0.0.1:5363/");
  const send = async (text, count) => {
    await p.fill("textarea", text);
    await p.click("#send");
    for (let i = 0; i < 190; i++) {
      const res = await fetch("http://127.0.0.1:5363/replies");
      const status = JSON.parse(res.headers.get("X-Studio-Agent"));
      if (status.mode === "error" || (await res.json()).length >= count) break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    const { thread, replies } = await readAgent(dir);
    console.log("Replies", replies.length, replies.at(-1)?.text);
    assert.equal(replies.length, count);
    await p.getByText(replies.at(-1).text, { exact: true }).waitFor({ timeout: 7000 });
    return { thread, reply: replies.at(-1) };
  };
  const first = await send("Can you make the hats half as loud for bars 1 and 2? Keep the other parts.", 1);
  assert.ok(first.thread);
  assert.ok(first.reply.edition);
  await p.locator("#notes .note:not(.user):not(.guide) button").first().click();
  assert.equal(await p.locator("#takes option:checked").textContent(), first.reply.edition.name);
  const next = await send("What did you just change? One short sentence, no more changes.", 2);
  assert.equal(next.thread, first.thread);
  console.log("Same Codex session resumed and playable reply selected.");
} finally {
  await browser.close();
  server.close();
}
