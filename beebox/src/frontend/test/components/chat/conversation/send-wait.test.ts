// # A send that waits for its uploads
//
// One send at a time waits, whichever way it was sent. It can be taken back,
// and a send that ends that way has nothing to report.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createSendWait } from "../../../../src/components/chat/conversation/send-wait.js";
import { describeUploads } from "../../../../src/components/chat/InteractiveChat-layout/view/WaitingSendLine.js";
import type { FileItem, FileTransferState } from "../../../../src/input/emission-store.js";

function upload() {
  let finish = () => {};
  const done = new Promise<void>((resolve) => { finish = resolve; });
  return { uploads: () => done, finish: () => { finish(); } };
}
const reasonOf = (e: unknown) => (e instanceof Error ? e.name : e);

void test("The send goes when the uploads end; a second one is refused meanwhile", async (t) => {
  const wait = createSendWait();
  const { uploads, finish } = upload();
  const first = wait.wait({ uploads }).then(() => "sent");
  t.check(await wait.wait({ uploads }).catch(reasonOf), "AnotherSendWaitingError");
  finish();
  t.check(await first, "sent");
  t.check(wait.get(), null);
});

void test("Taken back, it does not go when the uploads end, and another can wait", async (t) => {
  const wait = createSendWait();
  const { uploads, finish } = upload();
  const first = wait.wait({ uploads }).catch(reasonOf);
  const stale = wait.get();
  stale?.cancel();
  t.check(await first, "SendCanceledError");
  const second = wait.wait({ uploads }).then(() => "sent");
  // The first one's button, pressed late, does not reach the second.
  stale?.cancel();
  finish();
  t.check(await second, "sent");
});

void test("A send with a limit gives up its place when the uploads outlast it", async (t) => {
  const wait = createSendWait();
  const { uploads, finish } = upload();
  t.check(await wait.wait({ uploads, limitMs: 5 }).catch(reasonOf), "UploadsOutlastSendError");
  const next = wait.wait({ uploads }).then(() => "sent");
  finish();
  t.check(await next, "sent");
});

void test("What it says it is waiting for", async (t) => {
  const file = (id: number, state: FileTransferState): FileItem => ({ id, originalName: `clip${String(id)}.mov`, size: 100, mimetype: "video/mp4", state });
  const image = (id: number) => ({ id, mimeType: "image/png", dataBase64: "", objectUrl: "", byteLength: 1, original: { status: "uploading" as const, progress: 0 } });
  const moving = file(1, { status: "uploading", progress: 0.43, secondsLeft: 130 });
  const says = (files: FileItem[], images: ReturnType<typeof image>[]) => describeUploads({ files, images });
  t.check(says([moving, file(2, { status: "uploaded", path: "p" })], [image(1)]), { what: "clip1.mov", progress: "43%, about 2 min left" });
  // One of two has no estimate yet, so there is none to give.
  t.check(says([moving, file(2, { status: "uploading", progress: 0 })], []), { what: "2 files", progress: "21%" });
  t.check(says([file(1, { status: "uploading", progress: 0.5, waiting: true })], []), { what: "clip1.mov", progress: "50%, waiting for the connection" });
  t.check(says([], [image(1), image(2)]), { what: "2 photos", progress: null });
});
