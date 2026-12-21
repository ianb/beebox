// # file-upload: every chat upload ends, with a reason
//
// A 340 MB video once sat at "uploading…" with nothing on screen or in the log:
// the transfer had stopped, and only an error event would have ended it.
// `uploadChatFile` now rejects whenever a transfer stops, and says what
// happened and whether a retry can help. It never ends one that is only slow.

import { mock } from "node:test";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { ChatFileUploadError, uploadChatFile } from "../../src/lib/file-upload.js";
import { CHAT_UPLOAD_CLIENT_MAX_BYTES } from "../../../shared/chat-upload-limit.js";

const SECOND = 1000;
const LANDED = { path: "_tmp/chat/batch-0001/notes.pdf", originalName: "notes.pdf", size: 4, mimetype: "application/pdf" };

/** The parts of `XMLHttpRequest` an upload uses, driven by hand. */
class FakeXhr {
  static last: FakeXhr | null = null;
  upload: { onprogress?: (e: { loaded: number; total: number; lengthComputable: boolean }) => void; onload?: () => void } = {};
  onload: () => void = () => {};
  onerror: () => void = () => {};
  onabort: () => void = () => {};
  status = 0;
  responseText = "";
  aborted = false;
  constructor() { FakeXhr.last = this; }
  open() {}
  setRequestHeader() {}
  send() {}
  abort() { this.aborted = true; this.onabort(); }
  moved(loaded: number) { this.upload.onprogress?.({ loaded, total: 100, lengthComputable: true }); }
  answer(status: number, responseText: string) { this.status = status; this.responseText = responseText; this.onload(); }
}

const settle = () => new Promise<void>((resolve) => { setImmediate(resolve); });

/** A page with a clock that moves only when told to. */
function page(t: Test) {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  const doc = { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} };
  const before = { window: globalThis.window, document: globalThis.document, XMLHttpRequest: globalThis.XMLHttpRequest };
  Object.assign(globalThis, {
    window: { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, location: { pathname: "/test/", origin: "http://localhost" } },
    document: doc,
    XMLHttpRequest: FakeXhr,
  });
  FakeXhr.last = null;
  t.teardown(() => { mock.timers.reset(); Object.assign(globalThis, before); });
  return doc;
}

/** Start an upload and report how it ended, or "uploading". */
async function start(file: File) {
  const controller = new AbortController();
  let outcome: unknown = "uploading";
  uploadChatFile(file, { batch: "batch-0001", signal: controller.signal, onProgress: () => {} }).then(
    (landed) => { outcome = landed; },
    (e: unknown) => { outcome = e instanceof ChatFileUploadError ? { kind: e.kind, message: e.message, final: e.final } : e; },
  );
  await settle();
  await settle();
  return {
    xhr: () => {
      if (FakeXhr.last === null) throw new TypeError("no request was sent");
      return FakeXhr.last;
    },
    remove: () => { controller.abort(); },
    outcome: async () => { await settle(); return outcome; },
  };
}

const notes = () => new File(["note"], "notes.pdf");

void test("A transfer that stops is ended; one that is slow, or waiting on the box, is not", async (t) => {
  const doc = page(t);
  const upload = await start(notes());
  // A byte every 20 s is slow, not stopped.
  for (const loaded of [10, 20, 30]) {
    mock.timers.tick(20 * SECOND);
    upload.xhr().moved(loaded);
  }
  t.check(await upload.outcome(), "uploading");
  // Hidden time does not count.
  doc.visibilityState = "hidden";
  mock.timers.tick(300 * SECOND);
  doc.visibilityState = "visible";
  t.check(await upload.outcome(), "uploading");
  // An event that reports the same count is not movement.
  mock.timers.tick(20 * SECOND);
  upload.xhr().moved(30);
  mock.timers.tick(12 * SECOND);
  t.check(await upload.outcome(), { kind: "stalled", message: "The upload stopped moving.", final: false });
  t.check(upload.xhr().aborted, true);

  const slowAnswer = await start(notes());
  slowAnswer.xhr().moved(100);
  slowAnswer.xhr().upload.onload?.();
  mock.timers.tick(100 * SECOND);
  t.check(await slowAnswer.outcome(), "uploading");
  mock.timers.tick(22 * SECOND);
  t.check(await slowAnswer.outcome(), { kind: "no-answer", message: "The file was sent, but the box did not answer.", final: false });
});

void test("A file over the limit is refused before a request exists", async (t) => {
  page(t);
  const upload = await start(Object.defineProperty(notes(), "size", { value: CHAT_UPLOAD_CLIENT_MAX_BYTES + 1 }));
  t.check(await upload.outcome(), { kind: "too-large", message: "This file is too large. The limit is 50 MB per file.", final: true });
  t.check(FakeXhr.last, null);
});

// A removed file must release whatever is waiting on it, even while the
// browser is still trying to open the file.
void test("Removing the file ends the upload, and so does a file that never opens", async (t) => {
  page(t);
  let cancelled = 0;
  const never = () => Object.assign(notes(), { stream: () => new ReadableStream({ pull: () => new Promise<void>(() => {}), cancel: () => { cancelled += 1; } }) });
  const removed = await start(never());
  removed.remove();
  t.check(await removed.outcome(), { kind: "aborted", message: "The upload was interrupted.", final: false });

  const stuck = await start(never());
  mock.timers.tick(122 * SECOND);
  t.check(await stuck.outcome(), { kind: "read-stalled", message: "This device did not hand over the file.", final: false });
  // Neither leaves its read open behind it.
  t.check(cancelled, 2);

  const sending = await start(notes());
  sending.remove();
  t.check(await sending.outcome(), { kind: "aborted", message: "The upload was interrupted.", final: false });
  t.check(sending.xhr().aborted, true);
});

void test("Each answer reads as a reason, and Retry is offered only when it can help", async (t) => {
  page(t);
  const answered = async (status: number, body: string) => {
    const upload = await start(notes());
    upload.xhr().answer(status, body);
    return upload.outcome();
  };
  const nginxPage = "<html><head><title>413 Request Entity Too Large</title></head></html>";
  t.check(await answered(200, JSON.stringify(LANDED)), LANDED);
  t.check(await answered(413, nginxPage), { kind: "too-large", message: "This file is too large. The limit is 50 MB per file.", final: true });
  t.check(await answered(502, "<html>Bad gateway</html>"), { kind: "server", message: "The box could not take the file (error 502).", final: false });
  t.check(await answered(400, '{"error":"No file uploaded"}'), { kind: "refused", message: "The box refused the file: No file uploaded", final: true });
  t.check(await answered(401, "<html>Sign in</html>"), { kind: "refused", message: "You are signed out. Sign in again, then retry.", final: false });
  t.check(await answered(200, "<html>Sign in</html>"), { kind: "malformed", message: "The box's answer could not be read.", final: false });
});
