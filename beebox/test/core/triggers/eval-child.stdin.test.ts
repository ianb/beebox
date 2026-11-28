// # The evaluation child's job input
//
// The server spawns the child and then writes the job to its stdin. The child
// must wait for the whole job: a synchronous read of a pipe that has no data
// yet failed with EAGAIN and crashed the evaluation.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { PassThrough } from "node:stream";
import { readStdinJson } from "../../../src/core/triggers/eval-child/core.js";

void test("The job is read whole even when it arrives late and in pieces.", async (t) => {
  const input = new PassThrough();
  const read = readStdinJson(input);
  setTimeout(() => {
    input.write('{"file":"src/triggers/');
    setTimeout(() => input.end('watch.ts","entries":[1,2]}'), 10);
  }, 10);
  t.check(await read, { file: "src/triggers/watch.ts", entries: [1, 2] });
});
