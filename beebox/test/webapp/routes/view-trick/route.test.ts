// # A view's button runs a trick, and nothing else gets in
//
// The route behind `runTrick` (plan:app-cards-decisions.subplan, Track 4) is a way in
// for the box's own pages. Each check refuses alone, with all the others met.

import { t as tap } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { getOrCreateAgentToken } from "../../../../src/core/agent/token.js";
import { BROWSER_PASS_COOKIE, signBrowserPass } from "../../../../src/core/browser/pass.js";
import { signMobileSession } from "../../../../src/core/mobile/session.js";
import { signSession } from "../../../../src/webapp/auth.js";
import { consoleLines } from "../../../helpers/console-lines.js";
import { makeTestServer } from "../../../helpers/test-route-server.js";

const ORIGINAL_OWNER = process.env.BBX_OWNER_EMAIL;
process.env.BBX_OWNER_EMAIL = "priya@example.com";
delete process.env.BBX_PUBLIC_URL;
delete process.env.PUBLIC_URL;
delete process.env.BBX_DEV_APP_URL;

const ctx = await makeTestServer({ openAccess: false });
const open = await makeTestServer({ openAccess: true });
tap.teardown(async () => {
  await ctx.cleanup();
  await open.cleanup();
  if (ORIGINAL_OWNER === undefined) delete process.env.BBX_OWNER_EMAIL;
  else process.env.BBX_OWNER_EMAIL = ORIGINAL_OWNER;
});

const trick = (views: string, body: string) => `export const usage = "for a view";\n${views}\n${body}\n`;
const ECHO = "const input = JSON.parse(process.argv[2]!);\nif (input.fail) { console.log(JSON.stringify({ error: \"That item is gone.\" })); process.exitCode = 1; }\nelse if (input.crash) throw new Error(\"boom at /private/place\");\nelse console.log(JSON.stringify({ marked: input.id }));";
for (const box of [ctx, open]) {
  await box.seedView("board.tsx", "export const name = \"Board\";\nexport const rendersCardTypes = [\"memo\"];\nexport default function Board() { return null; }\n");
  await box.seed("_content/Porch.memo.card", "Boards.\n");
  await box.seed("_content/Porch.note.card", "Another type.\n");
  await box.seed("src/tricks/scripts/mark-read/index.ts", trick("export const views = [\"board\"];", ECHO));
  await box.seed("src/tricks/scripts/unlisted/index.ts", trick("", ECHO));
  await box.seed("src/tricks/scripts/turned-off/index.ts", trick("/*\nexport const views = [\"board\"];\n*/", ECHO));
  await box.seed("src/tricks/scripts/computed/index.ts", trick("export const views = [\"board\"].slice(0);", ECHO));
}
await fs.symlink("/etc/hosts", path.join(ctx.boxRoot, "_content/Out.memo.card"));

const session = (email: string) => `bbx_session=${signSession({ email, name: "Someone" })}`;
const OWNER = session("priya@example.com");
const FROM_PAGE = { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
const ASK = { trick: "mark-read", view: "board", card: "_content/Porch.memo.card", input: { id: 7 } };

async function press(change: { headers?: Record<string, string>; ask?: Record<string, unknown>; cookie?: string | null; box?: typeof ctx }): Promise<string> {
  const cookie = change.cookie === undefined ? OWNER : change.cookie;
  const answer = await (change.box ?? ctx).rawRequest({
    method: "POST", url: "/api/view-trick",
    headers: { ...FROM_PAGE, ...(cookie === null ? {} : { cookie }), ...change.headers },
    payload: { ...ASK, ...change.ask },
  });
  return `${String(answer.statusCode)} ${answer.payload}`;
}

void tap.test("a press from the box's own page runs the trick, and the log says who and what", async (t) => {
  t.check(await press({}), '200 {"value":{"marked":7}}');
  const pass = `${BROWSER_PASS_COOKIE}=${signBrowserPass(ctx.boxRoot, { ttlMs: 60_000, now: Date.now() }).value}`;
  t.check(await press({ cookie: pass, ask: { input: { id: 8 } } }), '200 {"value":{"marked":8}}');
  const phone = `bbx_mobile=${signMobileSession(ctx.boxRoot, { deviceId: "d1", createdBy: "priya@example.com", ttlMs: 60_000 })}`;
  t.check(await press({ cookie: phone, ask: { input: { id: 9 } } }), '200 {"value":{"marked":9}}');
  const lines = (await ctx.read(".beebox/view-tricks.jsonl")).trim().split("\n").map((line): unknown => JSON.parse(line));
  const line = { at: any(String), trick: "mark-read", view: "board", card: "_content/Porch.memo.card", result: "answered", reference: any(String) };
  t.check(lines, [{ ...line, caller: "priya@example.com", input: '{"id":7}' }, { ...line, caller: "box browser", input: '{"id":8}' }, { ...line, caller: "phone d1", input: '{"id":9}' }]);
});

void tap.test("a request that a page of the app did not make is refused", async (t) => {
  const notAPage = '403 {"error":"Only a view\'s button can run a trick here, over HTTPS or on localhost. An agent uses bbx trick."}';
  t.check(await press({ headers: { "sec-fetch-site": "cross-site" } }), notAPage);
  t.check(await press({ headers: { "sec-fetch-site": "same-site" } }), notAPage);
  t.check(await press({ headers: { "sec-fetch-site": "none" } }), notAPage);
  t.check(await press({ headers: { "sec-fetch-mode": "no-cors" } }), notAPage);
  t.check(await press({ headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } }), notAPage);
  const bare = await ctx.rawRequest({ method: "POST", url: "/api/view-trick", headers: { cookie: OWNER }, payload: ASK });
  t.check(`${String(bare.statusCode)} ${bare.payload}`, notAPage);
});

void tap.test("a caller who is not signed in to this box is refused, and so is a token", async (t) => {
  t.check(await press({ cookie: null }), '401 {"error":"Not authenticated"}');
  t.check(await press({ cookie: "bbx_session=forged" }), '401 {"error":"Not authenticated"}');
  t.check(await press({ cookie: session("sam@example.com") }), '403 {"error":"Not authorized for this box"}');
  const token = { authorization: `Bearer ${getOrCreateAgentToken(ctx.boxRoot)}` };
  t.check(await press({ cookie: null, headers: token }), '403 {"error":"A token cannot run a trick here. An agent uses bbx trick."}');
  t.check(await press({ headers: token }), '403 {"error":"A token cannot run a trick here. An agent uses bbx trick."}');
  t.check(await press({ box: open, cookie: null }), '403 {"error":"This server runs without sign-in, so a view\'s button cannot run a trick."}');
});

void tap.test("the trick must name the view, and the view must draw the card", async (t) => {
  const unnamed = (name: string, view: string) => `403 ${JSON.stringify({ error: `The trick "${name}" does not name this view. Its index.ts needs: export const views = ["${view}"];` })}`;
  t.check(await press({ ask: { trick: "unlisted" } }), unnamed("unlisted", "board"));
  t.check(await press({ ask: { trick: "turned-off" } }), unnamed("turned-off", "board"));
  t.check(await press({ ask: { trick: "computed" } }), unnamed("computed", "board"));
  t.check(await press({ ask: { view: "other" } }), unnamed("mark-read", "other"));
  t.check(await press({ ask: { trick: "absent" } }), '404 {"error":"This box has no trick named \\"absent\\"."}');
  t.check(await press({ ask: { card: "_content/Porch.note.card" } }), '403 {"error":"The view \\"board\\" does not draw this card."}');
  const noCard = '404 {"error":"The card is not in this box."}';
  t.check(await press({ ask: { card: "_content/Gone.memo.card" } }), noCard);
  t.check(await press({ ask: { card: "../Porch.memo.card" } }), noCard);
  t.check(await press({ ask: { card: "_content/Out.memo.card" } }), noCard);
  const badBody = '400 {"error":"The request does not name a trick, a view and a card."}';
  t.check(await press({ ask: { trick: "../mark-read" } }), badBody);
  t.check(await press({ ask: { also: 1 } }), badBody);
  t.check((await press({ ask: { input: "x".repeat(70_000) } })).slice(0, 3), "413");
});

void tap.test("a trick's own message reaches the person, and a crash does not show its details", async (t) => {
  const errors = consoleLines(t, "error");
  t.check(await press({ ask: { input: { fail: true } } }), '422 {"error":"That item is gone."}');
  t.check(await press({ ask: { input: { crash: true } } }), str`502 {"error":"The script did not finish (reference ${any(String)})."}`);
  t.check(errors().map((line) => line.includes("boom at /private/place")), [true]);
});
