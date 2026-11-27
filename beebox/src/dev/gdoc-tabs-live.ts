/**
 * Live check of Google Docs tab sync against the real Drive and Docs APIs
 * (plan:gdoc-tabs). Run it by hand after changing the docs handler, the tab
 * copier, or the Drive service; it is not part of the test suite.
 *
 *   pnpm gdoc-tabs-live --token-file <path>
 *
 * `<path>` is a JSON file `{ "refreshToken": "…" }` for a Google account that
 * granted the box scopes (`drive`, `documents.readonly`). The OAuth client
 * comes from `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` in the
 * environment (beebox/.env). No box and no secret store is touched: the
 * handler runs against a throwaway directory, and the throwaway doc it makes
 * in the account is deleted at the end.
 *
 * What it checks, in order: a three-tab doc (one nested) pulls as three tab
 * files; an edit to one tab pushes into that tab only and pulls back as
 * Google's own Markdown for it; the other tabs are unchanged; a batch
 * conditioned on a stale revision is rejected; no scratch doc is left.
 */

import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { docsHandler } from "../connectors/google-drive/handlers/docs/handler.js";
import type { FileState } from "../connectors/google-drive/types.js";
import type { GoogleAuthService } from "../services/google-auth.js";
import {
  createGoogleDriveService,
  RevisionMismatchError,
  type GoogleDriveService,
} from "../services/google-drive/core.js";

type LiveCheckProblem =
  | { kind: "missing-client" }
  | { kind: "missing-token-file" }
  | { kind: "token-refresh"; status: number }
  | { kind: "api"; path: string; status: number; body: string }
  | { kind: "no-tab-id" };

class LiveCheckError extends Error {
  constructor(problem: LiveCheckProblem) {
    const messages = {
      "missing-client": () => "GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET must be set",
      "missing-token-file": () => "--token-file is required",
      "token-refresh": () => (problem.kind === "token-refresh" ? `token refresh failed: HTTP ${String(problem.status)}` : ""),
      api: () => (problem.kind === "api" ? `${problem.path}: HTTP ${String(problem.status)} ${problem.body}` : ""),
      "no-tab-id": () => "addDocumentTab returned no tab id",
    } satisfies Record<LiveCheckProblem["kind"], () => string>;
    super(`gdoc-tabs-live: ${messages[problem.kind]()}`);
    this.name = "LiveCheckError";
  }
}

const tokenFileSchema = z.object({ refreshToken: z.string() });
const tokenResponseSchema = z.object({ access_token: z.string() });
const createdSchema = z.object({ documentId: z.string() });
const addTabSchema = z.object({
  replies: z.array(z.object({ addDocumentTab: z.object({ tabProperties: z.object({ tabId: z.string() }) }) })),
});

function authFromRefreshToken(refreshToken: string): GoogleAuthService {
  const clientId = process.env["GOOGLE_OAUTH_CLIENT_ID"];
  const clientSecret = process.env["GOOGLE_OAUTH_CLIENT_SECRET"];
  if (clientId === undefined || clientSecret === undefined) {
    throw new LiveCheckError({ kind: "missing-client" });
  }
  let cached: string | undefined;
  return {
    async getAccessToken() {
      if (cached !== undefined) return cached;
      const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" });
      const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body });
      if (!response.ok) throw new LiveCheckError({ kind: "token-refresh", status: response.status });
      cached = tokenResponseSchema.parse(await response.json()).access_token;
      return cached;
    },
  };
}

async function docsCall(auth: GoogleAuthService, opts: { path: string; body: unknown }): Promise<unknown> {
  const response = await fetch(`https://docs.googleapis.com/v1/${opts.path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await auth.getAccessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(opts.body),
  });
  if (!response.ok) throw new LiveCheckError({ kind: "api", path: opts.path, status: response.status, body: await response.text() });
  return response.json();
}

/** A throwaway doc: "Tab 1", "Guests", and "Seating" nested under Guests. */
async function makeTabbedDoc(auth: GoogleAuthService): Promise<string> {
  const { documentId } = createdSchema.parse(await docsCall(auth, { path: "documents", body: { title: "bbx gdoc-tabs live check (throwaway)" } }));
  const addTab = async (title: string, parentTabId?: string): Promise<string> => {
    const reply = addTabSchema.parse(await docsCall(auth, {
      path: `documents/${documentId}:batchUpdate`,
      body: { requests: [{ addDocumentTab: { tabProperties: { title, ...(parentTabId !== undefined && { parentTabId }) } } }] },
    }));
    const tabId = reply.replies[0]?.addDocumentTab.tabProperties.tabId;
    if (tabId === undefined) throw new LiveCheckError({ kind: "no-tab-id" });
    return tabId;
  };
  const guests = await addTab("Guests");
  const seating = await addTab("Seating", guests);
  const insert = (tabId: string, text: string) => ({ insertText: { location: { index: 1, tabId }, text } });
  await docsCall(auth, {
    path: `documents/${documentId}:batchUpdate`,
    body: { requests: [insert("t.0", "Soup.\n"), insert(guests, "Priya\n"), insert(seating, "Juni\n")] },
  });
  return documentId;
}

/** What Google's own importer and exporter make of some Markdown. */
async function googleRoundTrip(service: GoogleDriveService, markdown: string): Promise<string> {
  const id = await service.importMarkdownAsDocument({ name: "bbx gdoc-tabs live check reference", markdown });
  try {
    return await service.exportFile(id, "text/markdown");
  } finally {
    await service.deleteFile(id);
  }
}

const EDIT = [
  "# Menu",
  "",
  "Some **bold** text and a [link](https://example.com).",
  "",
  "- soup",
  "  - with bread",
  "- salad",
  "",
  "| Dish | Who |",
  "| --- | --- |",
  "| Soup | Priya |",
  "",
].join("\n");

function report(label: string, ok: boolean): boolean {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
  return ok;
}

async function run(service: GoogleDriveService, docId: string): Promise<boolean> {
  const dir = await mkdtemp(join(tmpdir(), "gdoc-tabs-live-"));
  const state: FileState = { contentHashes: {}, lastModified: "", extra: {} };
  const base = { cardPath: join(dir, "Live.gdoc.card"), localDir: join(dir, "Live.attach"), boxRoot: dir, service, state };
  let ok = true;

  await docsHandler.pull({ ...base, file: await service.getFile(docId) });
  const seating = await readFile(join(base.localDir, "tabs/Guests/Seating.md"), "utf8");
  ok = report("three tabs pull as three files", seating === "Juni  \n" || seating.trim() === "Juni") && ok;

  await writeFile(join(base.localDir, "tabs/Tab_1.md"), EDIT);
  const pushed = await docsHandler.push({ ...base, file: await service.getFile(docId) });
  ok = report("the edited tab pushes", pushed.wroteUpstream === true) && ok;
  await docsHandler.pull({ ...base, file: await service.getFile(docId) });

  const pulled = await readFile(join(base.localDir, "tabs/Tab_1.md"), "utf8");
  // Google's importer makes `-` lists; the Docs API can only create disc
  // bullets, which export as `*` (plan:gdoc-tabs, Prior art).
  const expected = (await googleRoundTrip(service, EDIT)).replaceAll(/^(\s*)- /gm, "$1* ");
  ok = report("the pushed tab pulls back as Google's own Markdown for the edit", pulled === expected) && ok;
  if (pulled !== expected) console.log({ pulled, expected });
  ok = report("the other tabs are unchanged", (await service.exportDocTab(docId, "t.0")) !== "" && (await readFile(join(base.localDir, "tabs/Guests.md"), "utf8")).includes("Priya")) && ok;
  const doc = await service.getDocument(docId);
  ok = report("the doc still has its tabs", doc.tabs.length === 2 && doc.tabs[1]?.childTabs?.length === 1) && ok;

  const before = (await service.getDocument(docId)).revisionId ?? "";
  const nudge = [{ insertText: { location: { index: 1, tabId: "t.0" }, text: "x" } }];
  await service.batchUpdateDocument(docId, { requests: nudge, requiredRevisionId: before });
  try {
    await service.batchUpdateDocument(docId, { requests: nudge, requiredRevisionId: before });
    ok = report("a stale revision is rejected", false) && ok;
  } catch (e) {
    ok = report("a stale revision is rejected", e instanceof RevisionMismatchError) && ok;
  }
  const left = await service.listScratchDocuments(new Date(Date.now() + 60_000).toISOString());
  ok = report("no scratch doc is left", left.length === 0) && ok;
  return ok;
}

/** A single-tab doc takes two edits in a row without a false conflict. */
async function runSingle(service: GoogleDriveService): Promise<boolean> {
  const docId = await service.importMarkdownAsDocument({ name: "bbx gdoc-tabs live check single (throwaway)", markdown: "One.\n" });
  try {
    const dir = await mkdtemp(join(tmpdir(), "gdoc-tabs-live-single-"));
    const state: FileState = { contentHashes: {}, lastModified: "", extra: {} };
    const base = { cardPath: join(dir, "One.gdoc.card"), localDir: join(dir, "One.attach"), boxRoot: dir, service, state };
    await docsHandler.pull({ ...base, file: await service.getFile(docId) });
    let ok = true;
    for (const body of ["Two.\n", "Three.\n"]) {
      await writeFile(join(base.localDir, "One.md"), body);
      const pushed = await docsHandler.push({ ...base, file: await service.getFile(docId) });
      // The pull reads metadata after the write, as `syncDriveFile` does.
      await docsHandler.pull({ ...base, file: await service.getFile(docId) });
      ok = report(`single-tab edit ${JSON.stringify(body)} pushes without a false conflict`, pushed.wroteUpstream === true) && ok;
      if (pushed.wroteUpstream !== true) console.log({ pushed, refused: state.extra["pushRefused"], lastModified: state.lastModified, now: (await service.getFile(docId)).modifiedTime });
    }
    return ok;
  } finally {
    await service.deleteFile(docId);
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { "token-file": { type: "string" } } });
  const tokenFile = values["token-file"];
  if (tokenFile === undefined) throw new LiveCheckError({ kind: "missing-token-file" });
  const { refreshToken } = tokenFileSchema.parse(JSON.parse(await readFile(tokenFile, "utf8")));
  const auth = authFromRefreshToken(refreshToken);
  const service = createGoogleDriveService(auth);
  const docId = await makeTabbedDoc(auth);
  let ok: boolean;
  try {
    ok = await run(service, docId);
  } finally {
    await service.deleteFile(docId);
  }
  ok = (await runSingle(service)) && ok;
  process.exitCode = ok ? 0 : 1;
}

await main();
