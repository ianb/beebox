// Tab copier: turns a scratch Google Doc body (recorded from real imports of
// Markdown, in test/fixtures/gdoc-tabs) into Docs API batchUpdate requests that
// rebuild it inside one tab, or reports the constructs it cannot write.

import { readFileSync } from "node:fs";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { buildTabCopy } from "../../../../../src/connectors/google-drive/handlers/docs/tab-copy.js";
import type { DocsRequest, TabCopyResult } from "../../../../../src/connectors/google-drive/handlers/docs/tab-copy.js";

const noTabs: ReadonlySet<string> = new Set();

// One line per request (`kind start-end payload`) keeps whole-sequence checks readable;
// the full request objects run to hundreds of lines per fixture.
function outline(request: DocsRequest): string {
  if ("insertText" in request) return `insertText @${request.insertText.location.index} ${JSON.stringify(request.insertText.text)}`;
  if ("insertTable" in request) {
    const { rows, columns, location } = request.insertTable;
    return `insertTable @${location.index} ${rows}x${columns}`;
  }
  if ("deleteParagraphBullets" in request) {
    const { startIndex, endIndex } = request.deleteParagraphBullets.range;
    return `deleteParagraphBullets ${startIndex}-${endIndex}`;
  }
  if ("createParagraphBullets" in request) {
    const { range, bulletPreset } = request.createParagraphBullets;
    return `createParagraphBullets ${range.startIndex}-${range.endIndex} ${bulletPreset}`;
  }
  if ("updateParagraphStyle" in request) {
    const { range, paragraphStyle } = request.updateParagraphStyle;
    return `updateParagraphStyle ${range.startIndex}-${range.endIndex} ${JSON.stringify(paragraphStyle)}`;
  }
  const { range, textStyle } = request.updateTextStyle;
  return `updateTextStyle ${range.startIndex}-${range.endIndex} ${JSON.stringify(textStyle)}`;
}

type Outlined = { ok: true; requests: string[] } | { ok: false; unsupported: string[] };

function outlined(result: TabCopyResult): Outlined {
  return result.ok ? { ok: true, requests: result.requests.map(outline) } : result;
}

function copyFixture(name: string, existingTabIds?: ReadonlySet<string>): TabCopyResult {
  const url = new URL(`../../../../fixtures/gdoc-tabs/${name}.scratch.json`, import.meta.url);
  const recorded: { body: unknown; lists: unknown } = JSON.parse(readFileSync(url, "utf8"));
  return buildTabCopy({ scratch: { body: recorded.body, lists: recorded.lists }, tabId: "t.9", existingTabIds: existingTabIds ?? noTabs });
}

function copyBody(content: unknown[]): TabCopyResult {
  return buildTabCopy({ scratch: { body: { content }, lists: {} }, tabId: "t.9", existingTabIds: noTabs });
}

void test("basic: headings and runs keep their styles, the last paragraph merges into the final newline", async (t) => {
  t.check(outlined(copyFixture("basic")), {
    ok: true,
    requests: [
      "insertText @1 \"A plain paragraph.\"",
      "deleteParagraphBullets 1-19",
      "updateParagraphStyle 1-20 {\"namedStyleType\":\"NORMAL_TEXT\"}",
      "updateTextStyle 1-19 {}",
      "insertText @1 \"Second heading\\n\"",
      "deleteParagraphBullets 1-16",
      "updateParagraphStyle 1-16 {\"namedStyleType\":\"HEADING_2\"}",
      "updateTextStyle 1-16 {}",
      "insertText @1 \"Some bold, italic, code, and a link.\\n\"",
      "deleteParagraphBullets 1-38",
      "updateParagraphStyle 1-38 {\"namedStyleType\":\"NORMAL_TEXT\"}",
      "updateTextStyle 1-6 {}",
      "updateTextStyle 6-10 {\"bold\":true}",
      "updateTextStyle 10-12 {}",
      "updateTextStyle 12-18 {\"italic\":true}",
      "updateTextStyle 18-20 {}",
      "updateTextStyle 20-24 {\"foregroundColor\":{\"color\":{\"rgbColor\":{\"red\":0.09411765,\"green\":0.5019608,\"blue\":0.21960784}}},\"weightedFontFamily\":{\"fontFamily\":\"Roboto Mono\",\"weight\":400}}",
      "updateTextStyle 24-32 {}",
      "updateTextStyle 32-36 {\"link\":{\"url\":\"https://example.com\"},\"underline\":true,\"foregroundColor\":{\"color\":{\"rgbColor\":{\"red\":0.06666667,\"green\":0.33333334,\"blue\":0.8}}}}",
      "updateTextStyle 36-38 {}",
      "insertText @1 \"Basic heading\\n\"",
      "deleteParagraphBullets 1-15",
      "updateParagraphStyle 1-15 {\"namedStyleType\":\"HEADING_1\"}",
      "updateTextStyle 1-15 {}",
    ],
  });
});

void test("lists: nesting becomes leading tabs, one bullet request per list, preset from level 0", async (t) => {
  t.check(outlined(copyFixture("lists")), {
    ok: true,
    requests: [
      "insertText @1 \"After the lists.\"",
      "deleteParagraphBullets 1-17",
      "updateParagraphStyle 1-18 {\"namedStyleType\":\"NORMAL_TEXT\"}",
      "updateTextStyle 1-17 {}",
      "insertText @1 \"\\n\"",
      "deleteParagraphBullets 1-2",
      "updateParagraphStyle 1-2 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"unit\":\"PT\"},\"indentFirstLine\":{\"unit\":\"PT\"},\"spaceAbove\":{\"unit\":\"PT\"},\"spaceBelow\":{\"unit\":\"PT\"}}",
      "updateTextStyle 1-2 {}",
      "insertText @1 \"first\\nsecond\\n\\tnested number\\n\"",
      "deleteParagraphBullets 1-29",
      "updateParagraphStyle 1-7 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"magnitude\":36,\"unit\":\"PT\"},\"indentFirstLine\":{\"magnitude\":18,\"unit\":\"PT\"}}",
      "updateParagraphStyle 7-14 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"magnitude\":36,\"unit\":\"PT\"},\"indentFirstLine\":{\"magnitude\":18,\"unit\":\"PT\"}}",
      "updateParagraphStyle 14-29 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"magnitude\":72,\"unit\":\"PT\"},\"indentFirstLine\":{\"magnitude\":54,\"unit\":\"PT\"}}",
      "updateTextStyle 1-7 {}",
      "updateTextStyle 7-14 {}",
      "updateTextStyle 15-29 {}",
      "createParagraphBullets 1-29 NUMBERED_DECIMAL_ALPHA_ROMAN",
      "insertText @1 \"open task\\n\"",
      "deleteParagraphBullets 1-11",
      "updateParagraphStyle 1-11 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"magnitude\":36,\"unit\":\"PT\"},\"indentFirstLine\":{\"magnitude\":18,\"unit\":\"PT\"}}",
      "updateTextStyle 1-11 {}",
      "createParagraphBullets 1-11 BULLET_CHECKBOX",
      "insertText @1 \"bullet one\\nbullet two\\n\\tnested bullet\\n\"",
      "deleteParagraphBullets 1-38",
      "updateParagraphStyle 1-12 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"magnitude\":36,\"unit\":\"PT\"},\"indentFirstLine\":{\"magnitude\":18,\"unit\":\"PT\"}}",
      "updateParagraphStyle 12-23 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"magnitude\":36,\"unit\":\"PT\"},\"indentFirstLine\":{\"magnitude\":18,\"unit\":\"PT\"}}",
      "updateParagraphStyle 23-38 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"magnitude\":72,\"unit\":\"PT\"},\"indentFirstLine\":{\"magnitude\":54,\"unit\":\"PT\"}}",
      "updateTextStyle 1-12 {}",
      "updateTextStyle 12-23 {}",
      "updateTextStyle 24-38 {}",
      "createParagraphBullets 1-38 BULLET_DISC_CIRCLE_SQUARE",
      "insertText @1 \"Lists\\n\"",
      "deleteParagraphBullets 1-7",
      "updateParagraphStyle 1-7 {\"namedStyleType\":\"HEADING_1\"}",
      "updateTextStyle 1-7 {}",
    ],
  });
});

void test("quote-table: blockquote indents survive, the table is inserted then filled last cell first", async (t) => {
  t.check(outlined(copyFixture("quote-table")), {
    ok: true,
    requests: [
      "insertText @1 \"Final paragraph with strike.\"",
      "deleteParagraphBullets 1-29",
      "updateParagraphStyle 1-30 {\"namedStyleType\":\"NORMAL_TEXT\"}",
      "updateTextStyle 1-22 {}",
      "updateTextStyle 22-28 {\"strikethrough\":true}",
      "updateTextStyle 28-29 {}",
      "insertText @1 \"\\n\"",
      "deleteParagraphBullets 1-2",
      "updateParagraphStyle 1-2 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"unit\":\"PT\"},\"indentFirstLine\":{\"unit\":\"PT\"},\"spaceAbove\":{\"unit\":\"PT\"},\"spaceBelow\":{\"unit\":\"PT\"}}",
      "updateTextStyle 1-2 {}",
      "insertTable @1 3x2",
      "deleteParagraphBullets 1-2",
      "updateParagraphStyle 1-2 {\"namedStyleType\":\"NORMAL_TEXT\"}",
      "insertText @17 \"b2\"",
      "deleteParagraphBullets 17-19",
      "updateParagraphStyle 17-20 {\"namedStyleType\":\"NORMAL_TEXT\",\"alignment\":\"START\"}",
      "updateTextStyle 17-19 {}",
      "insertText @15 \"a2\"",
      "deleteParagraphBullets 15-17",
      "updateParagraphStyle 15-18 {\"namedStyleType\":\"NORMAL_TEXT\",\"alignment\":\"START\"}",
      "updateTextStyle 15-17 {}",
      "insertText @12 \"b1\"",
      "deleteParagraphBullets 12-14",
      "updateParagraphStyle 12-15 {\"namedStyleType\":\"NORMAL_TEXT\",\"alignment\":\"START\"}",
      "updateTextStyle 12-14 {\"bold\":true}",
      "insertText @10 \"a1\"",
      "deleteParagraphBullets 10-12",
      "updateParagraphStyle 10-13 {\"namedStyleType\":\"NORMAL_TEXT\",\"alignment\":\"START\"}",
      "updateTextStyle 10-12 {}",
      "insertText @7 \"Col B\"",
      "deleteParagraphBullets 7-12",
      "updateParagraphStyle 7-13 {\"namedStyleType\":\"NORMAL_TEXT\",\"alignment\":\"START\"}",
      "updateTextStyle 7-12 {\"bold\":true}",
      "insertText @5 \"Col A\"",
      "deleteParagraphBullets 5-10",
      "updateParagraphStyle 5-11 {\"namedStyleType\":\"NORMAL_TEXT\",\"alignment\":\"START\"}",
      "updateTextStyle 5-10 {\"bold\":true}",
      "insertText @1 \"a quote line\\n\"",
      "deleteParagraphBullets 1-14",
      "updateParagraphStyle 1-14 {\"namedStyleType\":\"NORMAL_TEXT\",\"indentStart\":{\"magnitude\":30,\"unit\":\"PT\"},\"indentEnd\":{\"magnitude\":30,\"unit\":\"PT\"},\"indentFirstLine\":{\"magnitude\":30,\"unit\":\"PT\"}}",
      "updateTextStyle 1-14 {}",
      "insertText @1 \"Quote and table\\n\"",
      "deleteParagraphBullets 1-17",
      "updateParagraphStyle 1-17 {\"namedStyleType\":\"HEADING_2\"}",
      "updateTextStyle 1-17 {}",
    ],
  });
});

void test("tab-link: a link to an existing tab is kept", async (t) => {
  t.check(outlined(copyFixture("tab-link", new Set(["t.0"]))), {
    ok: true,
    requests: [
      "insertText @1 \"See the first tab for details.\"",
      "deleteParagraphBullets 1-31",
      "updateParagraphStyle 1-32 {\"namedStyleType\":\"NORMAL_TEXT\"}",
      "updateTextStyle 1-5 {}",
      "updateTextStyle 5-18 {\"link\":{\"tabId\":\"t.0\"},\"underline\":true,\"foregroundColor\":{\"color\":{\"rgbColor\":{\"red\":0.06666667,\"green\":0.33333334,\"blue\":0.8}}}}",
      "updateTextStyle 18-31 {}",
    ],
  });
});

void test("tab-link: a link to a tab that does not exist stops the push", async (t) => {
  t.check(outlined(copyFixture("tab-link")), {
    ok: false,
    unsupported: [
      "link to a tab that does not exist",
    ],
  });
});

void test("unsupported: horizontal rule, code block and image are all reported", async (t) => {
  t.check(outlined(copyFixture("unsupported")), {
    ok: false,
    unsupported: [
      "horizontal rule",
      "code block",
      "image",
    ],
  });
});

void test("a section break that is not the first element is unsupported", async (t) => {
  t.check(outlined(copyBody([{ sectionBreak: {} }, { paragraph: { elements: [] } }, { sectionBreak: {} }])), {
    ok: false,
    unsupported: [
      "section break",
    ],
  });
});

void test("an unknown structural element is reported by its key", async (t) => {
  t.check(outlined(copyBody([{ sectionBreak: {} }, { tableOfContents: {} }])), {
    ok: false,
    unsupported: [
      "tableOfContents",
    ],
  });
});

void test("an empty body produces no requests", async (t) => {
  t.check(outlined(copyBody([])), {
    ok: true,
    requests: [],
  });
});
