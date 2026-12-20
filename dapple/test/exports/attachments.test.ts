import assert from "node:assert/strict";
import { test } from "node:test";
import { attachments, rigPoint, twoBone } from "@ianb/dapple/geometry";

test("grips mirror about the prop pivot before the whole placement turns", () => {
  const grips = attachments({ left: [1, 0], right: [5, 0] }, [
    { translate: [10, 20], rotate: 90 },
    { pivot: [3, 0], scale: [-1, 1] },
  ]);
  assert.deepEqual(grips, { left: [10, 25], right: [10, 21] });
});

test("a posed grip can be out of reach", () => {
  const matrix = [0, 1, -1, 0, 10, 0] as const;
  const { handle } = attachments({ handle: [0, 1] }, [{ matrix }]);
  assert.deepEqual(handle, rigPoint(matrix, [0, 1]));
  const arm = twoBone([0, 0], handle, { upper: 4, lower: 3, bend: 1 });
  assert.equal(arm.reached, false);
  assert.deepEqual(arm.end, [7, 0]);
});
