import assert from "node:assert/strict";
import { test } from "node:test";
import { chainPanels, coverChain, inPolygon, type Section } from "@ianb/dapple/geometry";

test("a tight cut stretches through the warning threshold, including over a lining", () => {
  const cut: Section[] = [[0,0,6], [10,0,9]];
  const arm: Section[] = [[3,4,5], [10,0,4]];
  const lining = coverChain(cut, { body: [arm], clearance: 1, maxGrowth: 5 });
  assert.deepEqual(lining.growth, [5,0]);
  assert.equal(lining.withinBudget, true);
  const shell = coverChain(cut, { body: [arm, lining.chain], clearance: 2, maxGrowth: 5 });
  assert.deepEqual(shell.chain, [[0,0,13], [10,0,11]]);
  assert.equal(shell.peak, 7);
  assert.equal(shell.withinBudget, false);
  assert.deepEqual(cut, [[0,0,6], [10,0,9]]);
});

test("corresponding panels stay nested through rotation, reflection and reversal", () => {
  for (const sign of [-1,1]) {
    for (let i=0; i<=360; i++) {
      const angle = i*Math.PI/180;
      const arm: Section[] = [[0,0,9],[0,64,7],[sign*56*Math.sin(angle),64+56*Math.cos(angle),5]];
      const cut = arm.map(([x,y,r]): Section => [x+sign*4,y-3,r-2]);
      const fit = coverChain(cut, {body:[arm], clearance:2});
      const outer = chainPanels(fit.chain);
      for (const [j, panel] of chainPanels(arm).entries()) {
        const shell = outer[j];
        assert.ok(shell);
        for (const point of panel) assert.ok(inPolygon(point,shell));
      }
    }
  }
});

test("a folded chain keeps the opening, including single and nested end caps", () => {
  const panels = chainPanels([[0,0,4],[0,50,5],[32,0,5]]);
  assert.ok(!panels.some(p => inPolygon([16,10],p)));
  for (const sections of [[[0,0,9]], [[0,0,9],[0,0,3]], [[2,0,3],[0,0,9]]] as const) {
    const [panel] = chainPanels(sections);
    assert.ok(panel && inPolygon([-8,0],panel));
  }
});

test("invalid sections, budgets and missing correspondences fail early", () => {
  const cut: Section[] = [[0,0,1]];
  assert.throws(() => chainPanels([]));
  assert.throws(() => chainPanels([[NaN,0,1]]));
  assert.throws(() => chainPanels([[0,0,0]]));
  assert.throws(() => coverChain(cut,{body:[[...cut,...cut]]}));
  assert.throws(() => coverChain(cut,{body:[cut],clearance:-1}));
  assert.throws(() => coverChain(cut,{body:[cut],maxGrowth:Infinity}));
});
