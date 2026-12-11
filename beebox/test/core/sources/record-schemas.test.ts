// # Record schemas: a date-time with an offset is a date-time
//
// A box's record schema is JSON Schema (`src/core/sources/record-schemas.ts`).
// `format: "date-time"` there means RFC 3339, which most sites send with a
// UTC offset, not `Z`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { loadRecordSchema } from "../../../src/core/sources/record-schemas.js";
import { writeRecordSchema } from "../../helpers/source-fixtures.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

void test("a date-time field accepts an offset and Z, and refuses a bare date", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await writeRecordSchema(box.root, {
    name: "session",
    schema: { type: "object", required: ["start"], properties: { start: { type: "string", format: "date-time" }, tags: { type: "array", items: { type: "string", format: "date-time" } } } },
  });
  const { validate } = await loadRecordSchema(box.root, "session");
  t.check(validate({ start: "2026-12-14T18:30:00-06:00", tags: ["2026-12-14T18:30:00Z"] }), []);
  t.check(validate({ start: "2026-12-14T18:30:00.250+01:00" }), []);
  t.check(validate({ start: "2026-12-14" }).map((line) => line.split(":")[0]), ["start"]);
  t.check(validate({ start: "2026-12-14T18:30:00-06:00", tags: ["soon"] }).map((line) => line.split(":")[0]), ["tags.0"]);
});
