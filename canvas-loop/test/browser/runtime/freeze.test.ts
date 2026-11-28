// The browser model freeze skips subtrees it froze whole before, and only those.
import assert from "node:assert/strict";
import { test } from "node:test";
import { frozen } from "../../../src/browser/runtime/freeze.js";

test("a subtree reached through a getter is frozen again each time: the getter can return a new object", () => {
  const rows = [{ n: 0 }, { n: 1 }];
  let selected = 0;
  const root = { nested: { get child(): { n: number } { return rows[selected] ?? { n: -1 }; } } };
  frozen(root);
  assert.ok(Object.isFrozen(rows[0]));
  selected = 1;
  frozen(root);
  assert.ok(Object.isFrozen(rows[1]), "the getter's new answer is frozen too");
});

test("plain data frozen once is frozen with everything under it; a cycle still freezes", () => {
  const leaf = { a: [1, 2] };
  const model = { kept: leaf, again: { kept: leaf } };
  frozen(model);
  assert.ok(Object.isFrozen(leaf) && Object.isFrozen(leaf.a));
  const ring: { next?: unknown; v: number } = { v: 1 };
  ring.next = { back: ring };
  frozen(ring);
  assert.ok(Object.isFrozen(ring) && Object.isFrozen(ring.next));
});

test("a getter that writes to an earlier child still runs before that child is frozen", () => {
  const model = { child: { ready: false }, get late(): boolean { this.child.ready = true; return true; } };
  assert.doesNotThrow(() => frozen(model));
  assert.ok(model.child.ready && Object.isFrozen(model.child));
});
