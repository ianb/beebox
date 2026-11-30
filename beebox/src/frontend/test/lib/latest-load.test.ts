// # Figure module loads — only the latest sets state
//
// A figure loads its module on mount, on an edit and on a reconnect, and
// the loads can finish out of order. The older of two loads must set no
// module, no notice and no loading state, so a module never runs beside
// still images meant for another compile (plan:canvas-loop-tiles).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { LatestLoad } from "../../src/lib/latest-load.js";

/** A load the test settles by hand. */
function pending<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

void test("the older of two loads, finishing last, applies nothing", async (t) => {
  const loads = new LatestLoad();
  const applied: string[] = [];
  const older = pending<string>();
  const newer = pending<string>();
  const first = loads.run(() => older.promise, (o) => applied.push(o.ok ? `module ${o.value}` : "notice"));
  const second = loads.run(() => newer.promise, (o) => applied.push(o.ok ? `module ${o.value}` : "notice"));
  newer.resolve("B");
  older.resolve("A");
  t.check(await Promise.all([first, second]), [false, true]);
  t.check(applied, ["module B"]);
});

void test("an older load that fails last shows no notice; a superseded load applies nothing", async (t) => {
  const loads = new LatestLoad();
  const applied: string[] = [];
  const older = pending<string>();
  const first = loads.run(() => older.promise, (o) => applied.push(o.ok ? o.value : `error ${String(o.error)}`));
  t.check(await loads.run(async () => { throw new RangeError("compile failed"); }, (o) => applied.push(o.ok ? o.value : `error ${String(o.error)}`)), true);
  older.reject(new RangeError("network"));
  t.check(await first, false);
  const third = pending<string>();
  const late = loads.run(() => third.promise, (o) => applied.push(o.ok ? o.value : "error"));
  loads.supersede();
  third.resolve("C");
  t.check(await late, false);
  t.check(applied, ["error RangeError: compile failed"]);
});
