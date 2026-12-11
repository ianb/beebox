// # ISO-8601 durations
//
// One grammar and one millisecond conversion, shared by the question schema
// (which re-exports them) and any caller that needs a cadence.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { parseIso8601DurationMs, isIso8601Duration } from "../../src/shared/iso-duration.js";

const day = 86_400_000;

void test("A duration parses to milliseconds, and a bare P is not a duration.", async (t) => {
  t.check([parseIso8601DurationMs("P1W") / day, parseIso8601DurationMs("PT12H") / day, isIso8601Duration("P"), isIso8601Duration("P2W")], [
    7,
    0.5,
    false,
    true,
  ]);
});
