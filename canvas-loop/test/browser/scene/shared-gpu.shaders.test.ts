// A lost device turns shader effects off for the whole page only after a shader
// ran on the page (plan decision 3): every figure on that device says so in its
// notice, and the flag stays for the page. Its own file: the flag is module
// state that only a reload clears.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attachSketch } from "@ianbicking/canvas-loop/browser";
import { noteShaderRan, shadersOffOnPage } from "../../../src/browser/scene/shared-gpu.js";
import { asPlaygroundModule } from "../../../src/browser/sketch-types.js";
import { FakeElement, asHTMLCanvas, fakeGpu, fakeLease, makeModule, settle } from "../../fake-dom.js";
import type { FakeLease } from "../../fake-dom.js";

async function figures(leases: readonly FakeLease[]): Promise<(string | undefined)[][]> {
  const notices = leases.map((): (string | undefined)[] => []);
  for (const [i, lease] of leases.entries()) {
    attachSketch(asHTMLCanvas(new FakeElement("canvas")), { module: asPlaygroundModule(makeModule().module), seed: 1, paused: false, onFrame: () => {}, onNotice: (m) => notices[i]?.push(m), gpu: fakeGpu(async () => lease) });
  }
  await settle();
  return notices;
}

test("a loss where no shader ran leaves shaders on; a loss after one ran on the page turns them off for every figure on the page", async () => {
  const plain = fakeLease();
  const [alone] = await figures([plain]);
  plain.lose();
  assert.doesNotMatch(alone?.at(-1) ?? "", /Shader effects/);
  assert.equal(shadersOffOnPage(), false);

  const first = fakeLease();
  const shared = [first, Object.assign(fakeLease(), { gpu: first.gpu }), Object.assign(fakeLease(), { gpu: first.gpu })];
  const notices = await figures(shared);
  noteShaderRan();
  for (const lease of shared) lease.lose();
  for (const n of notices) assert.match(n.at(-1) ?? "", /Shader effects are turned off on this page until it is reloaded\.$/);
  assert.equal(shadersOffOnPage(), true);
});
