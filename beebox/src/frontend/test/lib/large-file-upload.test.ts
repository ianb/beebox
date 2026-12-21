// # large-file-upload: a big file gets there over a bad connection
//
// The box is a counter here: it adds a piece only where its file ends. The
// connection drops requests, and answers, on a schedule.

import { mock } from "node:test";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { ChatFileUploadError } from "../../src/lib/file-upload.js";
import { uploadLargeChatFile, type LargeUploadSession } from "../../src/lib/large-file-upload.js";
import { CHAT_LARGE_FILE_PIECE_BYTES } from "../../../shared/chat-upload-limit.js";

const SIZE = 2 * CHAT_LARGE_FILE_PIECE_BYTES + 5;
const LANDED = { path: "_tmp/chat/u1/clip.mov", originalName: "clip.mov", size: SIZE, mimetype: "video/quicktime" };

type Trouble = "drop-request" | "drop-answer" | { status: number };

/** A box, reached through requests that go wrong as `trouble` says, by request number. */
function boxBehind(t: Test, trouble: Record<number, Trouble>) {
  const requests: string[] = [];
  const box = { received: 0, requests };
  class FakeXhr {
    upload: { onprogress?: (e: object) => void; onload?: () => void } = {};
    onload = () => {};
    onerror = () => {};
    onabort = () => {};
    status = 0;
    responseText = "";
    line = "";
    open(method: string, url: string) { this.line = `${method} ${url.replace(/^.*large-upload/, "")}`; }
    setRequestHeader() {}
    abort() {}
    answer(status: number, body: object) { this.status = status; this.responseText = JSON.stringify(body); this.onload(); }
    send(body: Blob | string | null) {
      const problem = trouble[box.requests.length];
      box.requests.push(this.line);
      setImmediate(() => {
        if (problem === "drop-request") { this.onerror(); return; }
        if (typeof problem === "object") { this.answer(problem.status, {}); return; }
        const [status, answer] = this.serve(body);
        if (problem === "drop-answer") this.onerror();
        else this.answer(status, answer);
      });
    }
    serve(body: Blob | string | null): [number, object] {
      if (this.line.startsWith("POST")) return [200, { uploadId: "u1" }];
      if (this.line.startsWith("GET")) return [200, { received: box.received, file: box.received === SIZE ? LANDED : null }];
      if (Number(this.line.split("offset=")[1]) !== box.received) return [409, { received: box.received }];
      box.received += body instanceof Blob ? body.size : 0;
      return [200, { received: box.received }];
    }
  }
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"] });
  const before = { window: globalThis.window, document: globalThis.document, XMLHttpRequest: globalThis.XMLHttpRequest };
  Object.assign(globalThis, {
    window: { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, location: { pathname: "/test/", origin: "http://localhost" } },
    document: { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} },
    XMLHttpRequest: FakeXhr,
  });
  t.teardown(() => { mock.timers.reset(); Object.assign(globalThis, before); });
  return box;
}

const fresh = (): LargeUploadSession => ({ apiBase: "/test/api", uploadId: null });

async function upload(file: File, session: LargeUploadSession) {
  let outcome: unknown = null;
  let waits = 0;
  const sent: number[] = [];
  uploadLargeChatFile(file, { session, signal: new AbortController().signal, onSent: (n) => { sent.push(n); }, onWaiting: () => { waits += 1; } }).then(
    (landed) => { outcome = landed; },
    (e: unknown) => { outcome = e instanceof ChatFileUploadError ? { kind: e.kind, final: e.final } : e; },
  );
  for (let i = 0; i < 20_000 && outcome === null; i++) {
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    if (i % 10 === 9) mock.timers.tick(1000);
  }
  return { outcome, waits, sent, session };
}

const clip = () => new File([new Uint8Array(SIZE)], "clip.mov", { type: "video/quicktime" });

void test("A piece whose answer was lost is not sent again", async (t) => {
  const box = boxBehind(t, { 0: { status: 502 }, 3: "drop-answer" });
  const { outcome, waits } = await upload(clip(), fresh());
  const second = CHAT_LARGE_FILE_PIECE_BYTES;
  t.check({ outcome, waits, received: box.received, requests: box.requests }, {
    outcome: LANDED, waits: 2, received: SIZE,
    requests: [
      "POST ", "POST ", "GET /u1", "PUT /u1?offset=0",
      "GET /u1", `PUT /u1?offset=${String(second)}`, `PUT /u1?offset=${String(2 * second)}`, "GET /u1",
    ],
  });
});

void test("No room ends it at once; a retry continues from what the box has", async (t) => {
  const box = boxBehind(t, { 3: { status: 507 } });
  const failed = await upload(clip(), fresh());
  t.check({ outcome: failed.outcome, waits: failed.waits }, { outcome: { kind: "no-room", final: false }, waits: 0 });
  const retried = await upload(clip(), failed.session);
  t.check(retried.outcome, LANDED);
  // The first PUT is the refused one. Nothing is started twice.
  t.check(box.requests.slice(0, 6), ["POST ", "GET /u1", "PUT /u1?offset=0", `PUT /u1?offset=${String(CHAT_LARGE_FILE_PIECE_BYTES)}`, "GET /u1", `PUT /u1?offset=${String(CHAT_LARGE_FILE_PIECE_BYTES)}`]);
});

void test("It gives up in the end when the connection never returns", async (t) => {
  boxBehind(t, Object.fromEntries(Array.from({ length: 200 }, (_unused, i) => [i, "drop-request" as const])));
  const { outcome, waits } = await upload(clip(), fresh());
  t.check({ outcome, waits }, { outcome: { kind: "network", final: false }, waits: 60 });
});
