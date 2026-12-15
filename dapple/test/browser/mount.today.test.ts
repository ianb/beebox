// mountFigure passes a host's `today` to the sketch's `u.clock.date`; without one the
// sketch sees the viewer's local date. Own process, so the fake DOM stays contained.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mountFigure } from "@ianb/dapple/browser";
import type { UpdateTools } from "@ianb/dapple";
import { localToday } from "../../src/core/today.js";
import { FakeElement, asHTMLElement, fakeGpu, settle } from "../fake-dom.js";

function mount(today: string | undefined): { dates: string[]; errors: unknown[]; teardown: () => void } {
  const dates: string[] = [];
  const errors: unknown[] = [];
  const module = {
    size: { width: 20, height: 20 },
    accepts: { clock: "date" },
    init: (u: UpdateTools<{ clock: "date" }>) => {
      dates.push(u.clock.date);
      return {};
    },
    update: (model: object) => model,
    draw: () => null,
  };
  const teardown = mountFigure(asHTMLElement(new FakeElement("div")), { module, gpu: fakeGpu(), onError: (e) => errors.push(e), ...(today === undefined ? {} : { today }) });
  return { dates, errors, teardown };
}

test("mountFigure: today reaches init; without it, the viewer's local date; a bad one fails the mount", async () => {
  const given = mount("2026-11-29");
  await settle();
  assert.deepEqual(given.dates, ["2026-11-29"]);
  given.teardown();
  const local = mount(undefined);
  await settle();
  assert.deepEqual(local.dates, [localToday()]);
  local.teardown();
  const bad = mount("tomorrow");
  await settle();
  assert.deepEqual(bad.dates, [], "init does not run");
  assert.match(String(bad.errors[0]), /SketchUsageError: Figure API misuse: today: a date must be "YYYY-MM-DD", got "tomorrow"/u);
  bad.teardown();
});
