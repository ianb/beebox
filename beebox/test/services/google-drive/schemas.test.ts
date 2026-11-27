// # Inbound Google Drive response schemas
//
// `services/google-drive-schemas.ts` holds the narrow, drift-tolerant zod schemas
// that `validateResponse` runs over the raw Drive / Sheets / Docs API responses
// the real `createGoogleDriveService` consumes. Only the fields we read are
// modelled; unknown extra keys pass; a missing REQUIRED field is loud drift.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import {
  validateResponse,
  ConnectorResponseError,
} from "../../../src/services/connector-response.js";
import {
  driveGetFileSchema,
  driveFileListSchema,
  spreadsheetMetadataSchema,
  sheetValuesSchema,
  documentStructureSchema,
  driveCommentListSchema,
} from "../../../src/services/google-drive/schemas.js";
import type { z } from "zod";

function vErr(raw: unknown, ctx: { schema: z.ZodType; service: string; operation: string }): ConnectorResponseError | null {
  try { validateResponse(raw, ctx); return null; } catch (e) { return e instanceof ConnectorResponseError ? e : null; }
}

// ## getFile — well-shaped file validates, drift throws
//
// A file with the fields we consume (plus extra keys Google sends) passes;
// unknown keys are ignored.
void test("A file with the fields we consume (plus extra keys Google sends) passes; unkn...", async (t) => {
  const file = {
    id: "f1", name: "Budget", mimeType: "application/vnd.google-apps.spreadsheet",
    modifiedTime: "2026-03-29T10:00:00Z", trashed: false,
    owners: [{ emailAddress: "a@example.com", displayName: "A" }],
    webViewLink: "https://docs.google.com/x", capabilities: { canEdit: true },
  };
  validateResponse(file, { schema: driveGetFileSchema, service: "drive", operation: "getFile" });
  t.check("ok", "ok");

  // A file missing its `id` is real drift — a loud error naming service + operation.

  const bad = vErr({ name: "x", mimeType: "y", modifiedTime: "z" }, { schema: driveGetFileSchema, service: "drive", operation: "getFile" });
  t.check({ service: bad?.service, operation: bad?.operation, issues: bad?.issues }, {
    service: "drive",
    operation: "getFile",
    issues: [
      "id: Invalid input: expected string, received undefined",
      "trashed: Invalid input: expected boolean, received undefined",
    ],
  });
});

// ## File list, sheet values, spreadsheet metadata
//
// The list envelope shared by `listFiles`/`listSpreadsheets` — an absent `files`
// array is legal (empty page).
void test("The list envelope shared by listFiles/listSpreadsheets — an absent files arra...", async (t) => {
  validateResponse({ nextPageToken: "p2" }, { schema: driveFileListSchema, service: "drive", operation: "listFiles" });
  validateResponse({ values: [["Name", "Age"], ["Alice", "30"]] }, { schema: sheetValuesSchema, service: "drive", operation: "getSheetValues" });
  const meta = { spreadsheetId: "s1", properties: { title: "T" }, sheets: [{ properties: { sheetId: 0, title: "Sheet1" } }] };
  validateResponse(meta, { schema: spreadsheetMetadataSchema, service: "drive", operation: "getSpreadsheet" });
  t.check("ok", "ok");

  // A spreadsheet whose sheet is missing its numeric `sheetId` is drift:

  const bad = vErr(
    { spreadsheetId: "s1", properties: { title: "T" }, sheets: [{ properties: { title: "Sheet1" } }] },
    { schema: spreadsheetMetadataSchema, service: "drive", operation: "getSpreadsheet" },
  );
  t.check(bad?.issues, [
    "sheets.0.properties.sheetId: Invalid input: expected number, received undefined",
  ]);
});

// ## comments — envelope with optional author/resolved
void test("comments — envelope with optional author/resolved", async (t) => {
  const comments = {
    comments: [
      { id: "c1", content: "nice", author: { displayName: "A" }, resolved: false, createdTime: "2026-01-01T00:00:00Z" },
      { id: "c2", content: "fix this" },
    ],
  };
  validateResponse(comments, { schema: driveCommentListSchema, service: "drive", operation: "listComments" });
  t.check("ok", "ok");
});

// ## getDocument — the recursive document structure
//
// A Google Doc body is a tree: a `table` cell's `content` is itself an array of
// structural elements, so `documentStructureSchema` recurses through `z.lazy`.
// Read with `includeTabsContent=true`, each body sits in a tab, and tabs nest
// through `childTabs`. A realistic response — a paragraph with a text run and an
// equation, plus a table whose cell contains a nested paragraph, and a child
// tab — validates whole.
void test("A Google Doc body is a tree:", async (t) => {
  const doc = {
    documentId: "d1",
    title: "Design",
    revisionId: "rev-9",
    tabs: [{
      tabProperties: { tabId: "t.0", title: "Tab 1" },
      documentTab: {
    body: {
      content: [
        {
          paragraph: {
            elements: [
              { textRun: { content: "Hello ", suggestedInsertionIds: ["u1"] } },
              { equation: { suggestedInsertionIds: [] } },
            ],
          },
        },
        {
          table: {
            tableRows: [
              {
                tableCells: [
                  { content: [{ paragraph: { elements: [{ textRun: { content: "cell A1" } }] } }] },
                  { content: [{ paragraph: { elements: [{ textRun: { content: "cell A2" } }] } }] },
                ],
              },
            ],
          },
        },
      ],
    },
    inlineObjects: { img1: { objectId: "img1" } },
    footnotes: { fn1: {} },
      },
      childTabs: [{ tabProperties: { tabId: "t.1", title: "Child", parentTabId: "t.0" }, documentTab: { body: { content: [] } } }],
    }],
  };
  validateResponse(doc, { schema: documentStructureSchema, service: "drive", operation: "getDocument" });
  t.check("ok", "ok");

  // Recursion goes arbitrarily deep — a table cell holding a table holding a cell
  // holding a paragraph still validates.

  const deep = {
    documentId: "d2", title: "Nested", revisionId: "rev-1",
    tabs: [{ tabProperties: { tabId: "t.0", title: "Tab 1" }, documentTab: { body: { content: [
      { table: { tableRows: [ { tableCells: [
        { content: [ { table: { tableRows: [ { tableCells: [
          { content: [ { paragraph: { elements: [ { textRun: { content: "deep" } } ] } } ] },
        ] } ] } } ] },
      ] } ] } },
    ] } } }],
  };
  validateResponse(deep, { schema: documentStructureSchema, service: "drive", operation: "getDocument" });
  t.check("ok", "ok");

  // A read-only share omits `revisionId` (Google only populates it with edit
  // access) — a valid document, not drift:

  const oneTab = [{ tabProperties: { tabId: "t.0", title: "Tab 1" } }];
  validateResponse({ documentId: "d3", title: "ReadOnly", tabs: oneTab }, { schema: documentStructureSchema, service: "drive", operation: "getDocument" });
  t.check("ok", "ok");

  // A document missing its `documentId` IS drift:

  const bad = vErr({ title: "x", revisionId: "r1", tabs: oneTab }, { schema: documentStructureSchema, service: "drive", operation: "getDocument" });
  t.check(bad?.issues, [
    "documentId: Invalid input: expected string, received undefined",
  ]);

  // So is a document without its tab tree: read as "no tabs", it would let a
  // whole-doc push delete them (plan:gdoc-tabs).

  const noTabs = vErr({ documentId: "d4", title: "x", revisionId: "r1" }, { schema: documentStructureSchema, service: "drive", operation: "getDocument" });
  t.check(noTabs?.issues, [
    "tabs: Invalid input: expected array, received undefined",
  ]);

  // Sheet cells can be raw numbers/booleans (unformatted numeric cells), not just
  // strings:

  validateResponse({ values: [["Name", "Paid"], ["Alice", 30], ["Bob", true]] }, { schema: sheetValuesSchema, service: "drive", operation: "getSheetValues" });
  t.check("ok", "ok");
});
