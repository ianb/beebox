// # Chat user-message display stripping
//
// `stripUserDisplayTags` removes the system-injected halves of a sent message
// before display. Inline `[file#N]` tokens are the machine half of the
// attachments contract (`chat-assemble.ts`): they anchor where an attached file
// sits in the text and resolve through the `<attachments>` block. The block is
// stripped and the file renders as its own chip, so the bare token used to
// survive into the visible bubble looking like a typo the user never wrote
// (field-test finding). Only tokens the block declares are stripped —
// user-typed lookalikes stay.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { extractFileAttachments, stripUserDisplayTags } from "../../../src/components/chat/message-parsing.js";

// A composed attach message: the block and its declared token both vanish; the
// prose stays intact.
void test("A composed attach message:", async (t) => {
  const sent = [
    "Here's the recipe [file#1] from my files.",
    "<attachments>",
    "[file#1]: _tmp/1723200000_lemon-chicken.txt",
    "</attachments>",
  ].join("\n");
  t.check(stripUserDisplayTags(sent).trim(), "Here's the recipe from my files.");
});

// The same message in the pre-rename form — every transcript written before
// 2026-08-25 looks like this, and the bubble must read the same either way.
void test("The same message in the pre-rename form — every transcript written before 202...", async (t) => {
  const legacy = [
    "Here's the recipe [file1] from my files.",
    "<attachments>",
    "[file1]: _tmp/1723200000_lemon-chicken.txt",
    "</attachments>",
  ].join("\n");
  t.check(stripUserDisplayTags(legacy).trim(), "Here's the recipe from my files.");
});

// A `[file1]` the user actually typed — no attachments block declaring it —
// is their own text and survives:
void test("A [file1] the user actually typed — no attachments block declaring it — is th...", async (t) => {
  t.check(stripUserDisplayTags("I renamed [file1] to notes.txt yesterday."), "I renamed [file1] to notes.txt yesterday.");
});

// An external assistant wrapper is transport metadata and must not appear in the
// visible message bubble.
void test("An external assistant wrapper is transport metadata and must not appear in th...", async (t) => {
  t.check(stripUserDisplayTags('<external-input source="apple-app-intents" user="Ari">Renew my passport</external-input>'), "Renew my passport");
});

// Declared and undeclared tokens in one message: only the declared one goes.
void test("Declared and undeclared tokens in one message:", async (t) => {
  const mixed = [
    "Compare [file2] with [file9].",
    "<attachments>",
    "[file2]: _tmp/1723200000_report.pdf",
    "</attachments>",
  ].join("\n");
  t.check(stripUserDisplayTags(mixed).trim(), "Compare with [file9].");
});

// ## Review-round cases: split blocks, punctuation, spacing
//
// `[imageN]` expansion splits a sent message into several text blocks, so the
// `<attachments>` block can live in a LATER block than a file token. Callers
// with the whole entry pass the declared ids in; the fragment then strips its
// token without seeing the declaration:
void test("[imageN] expansion splits a sent message into several text blocks, so the <at...", async (t) => {
  t.check(stripUserDisplayTags("see [file1] and more", { attachedFileIds: new Set([1]) }), "see and more");

  t.check(stripUserDisplayTags("see [file1] and more", { attachedFileIds: new Set() }), "see [file1] and more");
});

// A declared token takes its surrounding spaces with it — no stranded space
// before punctuation, no doubled interior space:
void test("A declared token takes its surrounding spaces with it — no stranded space bef...", async (t) => {
  const declared = { attachedFileIds: new Set([1]) };
  t.check(stripUserDisplayTags("Here's the recipe [file1].", declared), "Here's the recipe.");

  t.check(stripUserDisplayTags("[file1] is attached", declared), "is attached");
});

// ## A wake the server started itself shows nothing
//
// An interrupted chat's wake turn (`plan:interrupted-chat-wake`) is
// system-injected, like `<schedule-fired>`; the agent's reply is what the person
// sees.
void test("A wake the server started itself shows nothing", async (t) => {
  t.check(stripUserDisplayTags('<chat-app narration="off"/>\n<interrupted-wake at="2026-11-02T20:00:00.000Z">The Bee Box started this turn by itself.</interrupted-wake>').trim(), "");
  // A finished sub-agent's wake turn is the Bee Box's, not the person's (plan:codex-chat-app-server).
  t.check(stripUserDisplayTags('<background-wake at="2026-11-24T20:00:00.000Z" task="Build the view">The Bee Box started this turn by itself.</background-wake>').trim(), "");
});

// The chip shows the file's own name. Uploads land in one directory per
// message, `_tmp/chat/<batch>/<name>`; older transcripts used a flat
// `_tmp/<stamp>_<name>`. Neither prefix means anything to the person who sent it.
void test("The chip name drops the upload directory or the old timestamp prefix", async (t) => {
  const sent = [
    "<attachments>",
    "[file#1]: _tmp/chat/mwmhx0uq-fu4oekfs/agnostic-on-the-future.md",
    "[file#2]: _tmp/1723200000_lemon-chicken.txt",
    "</attachments>",
  ].join("\n");
  t.check(extractFileAttachments(sent).map((f) => f.displayName), ["agnostic-on-the-future.md", "lemon-chicken.txt"]);
});
