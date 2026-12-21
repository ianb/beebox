// # A large chat attachment, in pieces
//
// A file over 50 MB goes up in pieces of at most 8 MB. The box's byte count is
// the offset: a piece is added only where the file ends now, so one sent twice
// because its answer was lost is not added twice. The finished file is where
// the state says it is, in a directory of its own that the weekly sweep owns.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { appendToLargeUpload, cancelLargeUpload, startLargeUpload } from "../../../../src/core/chat/large-upload.js";
import { CHAT_LARGE_FILE_MAX_BYTES, CHAT_LARGE_FILE_PIECE_BYTES } from "../../../../src/shared/chat-upload-limit.js";
import { makeTestServer } from "../../../helpers/test-route-server.js";

const Started = z.object({ uploadId: z.string() });
const State = z.object({ received: z.number(), file: z.object({ path: z.string() }).nullable() });

async function server(t: Test) {
  const ctx = await makeTestServer();
  t.teardown(() => ctx.cleanup());
  const start = (body: object) => ctx.request({ method: "POST", url: "/api/chat/large-upload", payload: body });
  const put = (id: string, piece: { offset: number; bytes: Buffer }) => ctx.request({
    method: "PUT", url: `/api/chat/large-upload/${id}?offset=${String(piece.offset)}`,
    headers: { "content-type": "application/octet-stream" }, payload: piece.bytes,
  });
  const at = (method: "GET" | "DELETE", id: string) => ctx.request({ method, url: `/api/chat/large-upload/${id}` });
  return { ctx, start, put, at };
}

void test("Pieces join into the file, whatever is lost or repeated on the way", async (t) => {
  const { ctx, start, put, at } = await server(t);
  const { uploadId } = Started.parse((await start({ name: "my clip.mov", size: 10, mimetype: "video/quicktime" })).body);
  t.check(await at("GET", uploadId), { statusCode: 200, body: { received: 0, file: null } });
  t.check(await put(uploadId, { offset: 0, bytes: Buffer.from("01234") }), { statusCode: 200, body: { received: 5 } });
  // Its answer was lost, so the client sends it again; then it tries one too far ahead.
  t.check(await put(uploadId, { offset: 0, bytes: Buffer.from("01234") }), { statusCode: 409, body: { error: "The file continues elsewhere.", received: 5 } });
  t.check(await put(uploadId, { offset: 8, bytes: Buffer.from("89") }), { statusCode: 409, body: { error: "The file continues elsewhere.", received: 5 } });
  // More than the file said it was.
  t.check((await put(uploadId, { offset: 5, bytes: Buffer.from("567890") })).statusCode, 400);
  // Two tries at one piece at the same time: one lands.
  const both = await Promise.all([1, 2].map(() => put(uploadId, { offset: 5, bytes: Buffer.from("56789") })));
  t.check(both.map((res) => res.statusCode).toSorted(), [200, 409]);
  const done = await at("GET", uploadId);
  t.check(done, {
    statusCode: 200,
    body: { received: 10, file: { path: str`_tmp/chat/${any(String)}/my_clip.mov`, originalName: "my clip.mov", size: 10, mimetype: "video/quicktime" } },
  });
  t.check(await readFile(join(ctx.boxRoot, State.parse(done.body).file?.path ?? ""), "utf8"), "0123456789");
});

void test("Refused: over 1 GB, a piece over 8 MB, an upload that is not there", async (t) => {
  const { ctx, start, put, at } = await server(t);
  t.check(await start({ name: "a.mov", size: CHAT_LARGE_FILE_MAX_BYTES + 1, mimetype: "video/mp4" }), {
    statusCode: 413, body: { error: "This file is too large. The limit is 1 GB per file." },
  });
  t.check((await start({ name: "a.mov", size: 0, mimetype: "video/mp4" })).statusCode, 400);
  const { uploadId } = Started.parse((await start({ name: "../../a.mov", size: 2 * CHAT_LARGE_FILE_PIECE_BYTES, mimetype: "video/mp4" })).body);
  t.check((await put(uploadId, { offset: 0, bytes: Buffer.alloc(CHAT_LARGE_FILE_PIECE_BYTES + 1) })).statusCode, 413);
  t.check((await put(uploadId, { offset: 0, bytes: Buffer.alloc(CHAT_LARGE_FILE_PIECE_BYTES) })).statusCode, 200);
  t.check((await at("GET", "..%2F..%2Fetc")).statusCode, 404);
  // Canceled, it is gone from the box, and a late piece does not bring it back.
  t.check((await at("DELETE", uploadId)).statusCode, 200);
  t.check((await put(uploadId, { offset: CHAT_LARGE_FILE_PIECE_BYTES, bytes: Buffer.from("x") })).statusCode, 404);
  t.check((await at("DELETE", uploadId)).statusCode, 404);
  t.check(await readdir(join(ctx.boxRoot, "_tmp/chat")), []);
});

void test("The disk is never filled, and nobody else can read or extend an upload", async (t) => {
  const { ctx } = await server(t);
  const { boxRoot } = ctx;
  const GB = 1024 ** 3;
  const noRoom = "NoRoomForUploadError: The box does not have room for this file.";
  const record = { owner: "ann@example.com", originalName: "a.mov", storedName: "a.mov", size: GB, mimetype: "video/mp4" };
  await t.checkThrows(() => startLargeUpload({ boxRoot, record, freeBytes: async () => 2.5 * GB }), noRoom);
  const uploadId = await startLargeUpload({ boxRoot, record, freeBytes: async () => 4 * GB });
  // Room at the start, gone by the time this piece comes.
  const ref = { boxRoot, uploadId, owner: "ann@example.com" };
  await t.checkThrows(() => appendToLargeUpload(ref, { offset: 0, bytes: Buffer.from("x"), freeBytes: async () => 2 * GB }), noRoom);
  t.check(await appendToLargeUpload({ ...ref, owner: "bob@example.com" }, { offset: 0, bytes: Buffer.from("x") }), { status: "missing" });
  t.check(await appendToLargeUpload(ref, { offset: 0, bytes: Buffer.from("x"), freeBytes: async () => 4 * GB }), { status: "appended", received: 1 });
  // Someone else's cancel is refused, and does not let two pieces in at once.
  const room = async () => 4 * GB;
  const piece = () => appendToLargeUpload(ref, { offset: 1, bytes: Buffer.from("y"), freeBytes: room });
  const refused = cancelLargeUpload({ ...ref, owner: "bob@example.com" });
  const queued = piece();
  t.check(await refused, false);
  t.check((await Promise.all([queued, piece()])).map((outcome) => outcome.status), ["appended", "wrong-offset"]);
});
