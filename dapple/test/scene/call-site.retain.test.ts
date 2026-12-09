// An interned call site keeps its stack as text: a sketch object that only a
// frame of the call's stack referred to (a helper method's receiver) can be
// collected after the frame, while the site stays interned.
import assert from "node:assert/strict";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import { CallSites } from "../../src/scene/call-site.js";
import type { CallSite } from "../../src/scene/call-site.js";

setFlagsFromString("--expose-gc");
const collect: unknown = runInNewContext("gc");

class Helper {
  readonly data = new Float64Array(1024);
  constructor(readonly sites: CallSites) {}
  draw(): CallSite {
    return this.sites.here();
  }
}

/** The site of a call from a helper made here, and a weak reference to the helper. */
function drawOnce(sites: CallSites): { site: CallSite; helper: WeakRef<Helper> } {
  const helper = new Helper(sites);
  return { site: helper.draw(), helper: new WeakRef(helper) };
}

test("an interned site does not keep the receiver of the method that made the call", async () => {
  assert.ok(typeof collect === "function");
  const sites = new CallSites();
  // Two calls from one place, with the same callers.
  const [first, again] = [0, 1].map(() => drawOnce(sites));
  assert.ok(first !== undefined && again !== undefined);
  assert.equal(again.site, first.site, "the site is interned");
  // A WeakRef made in this job holds its target until the job ends.
  await new Promise((done) => setImmediate(done));
  collect();
  assert.equal(first.helper.deref(), undefined, "the first helper is collected");
  assert.equal(again.helper.deref(), undefined, "and the second");
  assert.ok(first.site.line?.includes("call-site.retain.test.ts"), first.site.line);
});
