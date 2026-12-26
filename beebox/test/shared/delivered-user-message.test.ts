// # Delivered user-message codec
//
// `DeliveredUserMessage` is the closed set of first-class user messages that the
// server delivers as pseudo-XML. Each kind must serialize, parse from persisted
// transcript text, and render through an exhaustive frontend dispatch.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import {
  DELIVERED_USER_MESSAGE_KINDS,
  parseDeliveredUserMessageParts,
  serializeDeliveredUserMessage,
  type DeliveredUserMessage,
  type DeliveredUserMessageKind,
  type DeliveredUserMessagePart,
} from "../../src/shared/delivered-user-message.js";

const fixtures = {
  capture: {
    kind: "capture",
    doc: "tmp-capture/x.capture-session.card",
    images: 2,
    audio: "0:00",
    summary: "Two reference photos.",
    partial: false,
    transcriptionFailed: false,
  },
  upload: {
    kind: "upload",
    doc: "tmp-upload/b/Batch.upload-batch.card",
    files: 3,
    bytes: "2 KB",
    failed: 0,
    note: "Reference documents.",
    summary: "3 files uploaded (2 KB).",
  },
  "question-handoff": {
    kind: "question-handoff",
    doc: "_bookkeeping/questions/Talks_Guide.question.card",
    title: "Which talks go in the \"guide\" & <why>?",
  },
  call: {
    kind: "call",
    people: "Priya Marlowe, Tomas Marlowe",
    duration: "12:04",
    started: "2026-11-12T19:02:00.000Z",
    partial: "Tomas Marlowe's audio could not be transcribed.",
    skew: null,
    transcript: "[0:04] Priya Marlowe: is it </call> or <call>? & which\n[0:09] Tomas Marlowe (in chat): dessert",
  },
  trigger: {
    kind: "trigger",
    label: "Water \"check\"",
    file: "src/triggers/water.ts",
    card: "_content/Lab #1.figure.card",
    fire: 1,
    entries: 11,
    done: true,
    text: "That's water: H2O, not </text> & more.",
    note: "Correct on the first attempt.",
  },
} satisfies { [K in DeliveredUserMessageKind]: Extract<DeliveredUserMessage, { kind: K }> };

const captureWire = serializeDeliveredUserMessage(fixtures.capture);
const uploadWire = serializeDeliveredUserMessage(fixtures.upload);

function partSummary(parts: DeliveredUserMessagePart[]) {
  return parts.map((part) => {
    if (part.kind === "text") return { kind: part.kind, text: part.text };
    if (part.kind === "call") return { kind: part.kind, started: part.started };
    return part.kind === "trigger" ? { kind: part.kind, label: part.label } : { kind: part.kind, doc: part.doc };
  });
}

function serializedFixtures(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fixtures).map(([kind, message]) => [kind, serializeDeliveredUserMessage(message)]),
  );
}

function parsedFixtures(): Record<string, DeliveredUserMessagePart[]> {
  return Object.fromEntries(
    Object.entries(fixtures).map(([kind, message]) => [
      kind,
      parseDeliveredUserMessageParts(serializeDeliveredUserMessage(message)),
    ]),
  );
}

/** Each fixture serialized, parsed, and serialized again; undefined unless it parses to one chip. */
function roundTrippedFixtures(): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(fixtures).map(([kind, message]) => {
      const parts = parseDeliveredUserMessageParts(serializeDeliveredUserMessage(message));
      const parsed = parts.length === 1 ? parts.at(0) : undefined;
      return [kind, parsed !== undefined && parsed.kind !== "text" ? serializeDeliveredUserMessage(parsed) : undefined];
    }),
  );
}

// ## Every kind has canonical wire bytes and parses back to the same model
//
// The fixture record documents one canonical example per current kind. Source
// typechecking enforces the codec registry, serializer, and renderer dispatch;
// this test pins their runtime wire behavior. Canonical wire models preserve
// values such as `audio="0:00"`; the chip decides whether that value is visually
// omitted.
void test("The fixture record documents one canonical example per current kind.", async (t) => {
  t.check(serializedFixtures(), {
    capture: `<capture doc="tmp-capture/x.capture-session.card" images="2" audio="0:00">
Two reference photos.
</capture>`,
    upload: `<upload doc="tmp-upload/b/Batch.upload-batch.card" files="3" bytes="2 KB">
Reference documents.

3 files uploaded (2 KB).
</upload>`,
    "question-handoff": `<question-handoff doc="_bookkeeping/questions/Talks_Guide.question.card" title="Which talks go in the &quot;guide&quot; &amp; &lt;why&gt;?">
Figure out the question at _bookkeeping/questions/Talks_Guide.question.card, which the person handed to you from the question card. Use the figure-it-out skill.
</question-handoff>`,
    // A call's body is escaped, so speech or chat text can never close the block early.
    call: `<call people="Priya Marlowe, Tomas Marlowe" duration="12:04" started="2026-11-12T19:02:00.000Z" partial="Tomas Marlowe's audio could not be transcribed.">
[0:04] Priya Marlowe: is it &lt;/call&gt; or &lt;call&gt;? &amp; which
[0:09] Tomas Marlowe (in chat): dessert
</call>`,
    // A trigger's text and note are children, escaped the same way; the label is an attribute.
    trigger: `<trigger label="Water &quot;check&quot;" file="src/triggers/water.ts" card="_content/Lab #1.figure.card" fire="1" entries="11" done="1">
<text>That's water: H2O, not &lt;/text&gt; &amp; more.</text>
<note>Correct on the first attempt.</note>
</trigger>`,
  });

  t.check(parsedFixtures(), {
    capture: [
      {
        kind: "capture",
        doc: "tmp-capture/x.capture-session.card",
        images: 2,
        audio: "0:00",
        summary: "Two reference photos.",
        partial: false,
        transcriptionFailed: false,
      },
    ],
    upload: [
      {
        kind: "upload",
        doc: "tmp-upload/b/Batch.upload-batch.card",
        files: 3,
        bytes: "2 KB",
        failed: 0,
        note: "Reference documents.",
        summary: "3 files uploaded (2 KB).",
      },
    ],
    "question-handoff": [
      {
        kind: "question-handoff",
        doc: "_bookkeeping/questions/Talks_Guide.question.card",
        title: "Which talks go in the \"guide\" & <why>?",
      },
    ],
    call: [fixtures.call],
    trigger: [fixtures.trigger],
  });

  const kinds: string[] = [...DELIVERED_USER_MESSAGE_KINDS].toSorted();
  t.check(kinds, Object.keys(fixtures).toSorted());

  t.check(roundTrippedFixtures(), serializedFixtures());
});

// The serializer rejects every delimiter that would truncate a `doc` attribute.
void test("The serializer rejects every delimiter that would truncate a doc attribute.", async (t) => {
  await t.checkThrows(async () => (serializeDeliveredUserMessage({ ...fixtures.capture, doc: "tmp-capture/bad>path.card" })), "InvariantError");
});

// ## Persisted turns include a display-only `<chat-app>` snapshot
//
// This sanitized fixture has the exact structure observed in a real session
// JSONL: the snapshot is prepended to an otherwise ordinary delivered capture.
// The codec removes that display-only tag before it finds message blocks.
void test("This sanitized fixture has the exact structure observed in a real session JSONL:", async (t) => {
  const persisted = '<chat-app narration="off" prose="on" local-time="Tuesday 2026-08-04 13:42 CDT (afternoon)"/>\n' + captureWire;
  t.check(partSummary(parseDeliveredUserMessageParts(persisted)), [{ kind: "capture", doc: "tmp-capture/x.capture-session.card" }]);
});

// ## Queue-combined text and multiple deliveries remain in source order
//
// `ChatSession` joins queued sends with blank lines. The parser emits every
// structured block and preserves all surrounding user-visible text.
void test("ChatSession joins queued sends with blank lines.", async (t) => {
  const combined = "Please keep these together.\n\n" + captureWire + "\n\n" + uploadWire + "\n\nThen compare them.";
  t.check(partSummary(parseDeliveredUserMessageParts(combined)), [{ kind: "text", text: "Please keep these together.\n\n" }, { kind: "capture", doc: "tmp-capture/x.capture-session.card" }, { kind: "text", text: "\n\n" }, { kind: "upload", doc: "tmp-upload/b/Batch.upload-batch.card" }, { kind: "text", text: "\n\nThen compare them." }]);
});

// ## Invalid blocks stay visible without hiding later valid blocks
//
// A known tag with no `doc` is not a chip. Its bytes remain text, and scanning
// continues so a later valid delivery still renders structurally.
void test("A known tag with no doc is not a chip.", async (t) => {
  const malformed = '<capture images="1" audio="0:05">\nbroken\n</capture>';
  t.check(partSummary(parseDeliveredUserMessageParts(malformed + "\n\n" + uploadWire)), [{ kind: "text", text: "<capture images=\"1\" audio=\"0:05\">\nbroken\n</capture>\n\n" }, { kind: "upload", doc: "tmp-upload/b/Batch.upload-batch.card" }]);
});

// ## An old upload's introduction and failures survive
//
// The introduction is the person's own words and may have several paragraphs; the
// summary is the last one.
void test("An old upload's introduction and failures survive", async (t) => {
  const wire = '<upload doc="tmp-upload/c/Batch.upload-batch.card" files="2" bytes="1 KB" failed="3">\nReceipts from Tokyo.\n\nFile them under travel.\n\n2 files uploaded.\n</upload>';
  t.check(parseDeliveredUserMessageParts(wire), [{
    kind: "upload", doc: "tmp-upload/c/Batch.upload-batch.card", files: 2, bytes: "1 KB", failed: 3,
    note: "Receipts from Tokyo.\n\nFile them under travel.", summary: "2 files uploaded.",
  }]);
});

// ## Prose mentions and unknown tags are ordinary text
//
// Only standalone registered blocks become structured parts. A same-line wrapper
// mention and an unknown future-looking tag stay literal.
void test("Only standalone registered blocks become structured parts.", async (t) => {
  const mention = "see this: " + captureWire;
  t.check(partSummary(parseDeliveredUserMessageParts(mention)), [{ kind: "text", text: "see this: <capture doc=\"tmp-capture/x.capture-session.card\" images=\"2\" audio=\"0:00\">\nTwo reference photos.\n</capture>" }]);

  const unknown = "<new-delivery doc=\"x.card\">\nhello\n</new-delivery>";
  t.check(partSummary(parseDeliveredUserMessageParts(unknown)), [{ kind: "text", text: "<new-delivery doc=\"x.card\">\nhello\n</new-delivery>" }]);
});

// ## A rejected opener cannot hide a later valid delivery
//
// After rejecting a prose opener, scanning resumes inside the rejected span so a
// later standalone block still becomes a chip. A malformed standalone opener is
// also rejected when it would otherwise swallow a nested delivered block.
void test("After rejecting a prose opener, scanning resumes inside the rejected span so...", async (t) => {
  const proseOpener = "does the <capture> tag work?\n\n" + captureWire;
  t.check(partSummary(parseDeliveredUserMessageParts(proseOpener)), [{ kind: "text", text: "does the <capture> tag work?\n\n" }, { kind: "capture", doc: "tmp-capture/x.capture-session.card" }]);

  const unterminated = '<capture doc="broken.card">\nunfinished\n\n' + captureWire;
  t.check(partSummary(parseDeliveredUserMessageParts(unterminated)), [{ kind: "text", text: "<capture doc=\"broken.card\">\nunfinished\n\n" }, { kind: "capture", doc: "tmp-capture/x.capture-session.card" }]);
});
