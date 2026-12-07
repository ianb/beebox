// # extractSnippet — a user message reduced to the words the user typed
//
// `extractSnippet` feeds transcript listings and the starter title of a chat husk
// (`core/chat/husk.ts` `readSnippetTitle`). The raw user text carries markup the
// chat assembles around what was typed: the `<typed>`/`<speech>` shell, voice
// keyword markers, `<unsure>` confidence marks, and — when the user attached a
// selection from an open document — a `<user-selection>` element whose body is a
// quote from that document. A title must show the question, not the quote.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { extractSnippet } from "../../../src/cli/lib/session-text.js";

void test("line 14", async (t) => {
  const raw = "<typed user=\"boxholder\"><user-selection ref=\"/store/notes/Bread.doc.card\" pos=\"body; heading: Proofing the dough (#proofing-the-dough); ~line 42\">let it rise until doubled in size</user-selection>How long does that <unsure>usually</unsure> take?<send-message/></typed>";
  t.check(extractSnippet(raw, 80), "How long does that usually take?");
});

// The `<attachments>` block that resolves `[file#N]` and `[image#N]` tokens to
// `_tmp/` paths is machine text, not the user's words, and so are the tokens
// themselves; a title built from them read "[file#1] …<attachments> [image#1]:
// _tmp/2026-…png".
void test("The <attachments> block that resolves [file#N] and [image#N] tokens to tmp/ p...", async (t) => {
  t.check(extractSnippet("<typed user=\"boxholder\">[file#1] file this receipt [image#1]</typed>\n<attachments>\n[file#1]: _tmp/chat/m1abcd-x9y8z7w6/notes.txt\n[image#1]: _tmp/chat/m1abcd-x9y8z7w6/IMG_0001.jpg\n</attachments>", 80), "file this receipt");
});

// External assistant input keeps its text in transcript snippets and hides the
// platform wrapper and its source metadata.
void test("External assistant input keeps its text in transcript snippets and hides the...", async (t) => {
  t.check(extractSnippet('<external-input source="apple-app-intents" user="Ari">Renew my passport</external-input>'), "Renew my passport");
});

// A message that is only a selection has no words of the user's own, so there is
// no snippet — the husk stays untitled until the nightly review names it:
void test("A message that is only a selection has no words of the user's own, so there i...", async (t) => {
  t.check(extractSnippet("<typed user=\"boxholder\"><user-selection ref=\"/a.doc.card\" pos=\"body\">quoted</user-selection></typed>", 80), null);
});

// A "Decide for me" handoff is the box's instruction to its agent. The chat it
// starts is named for the question handed off, without the card path or skill.
void test("A Decide for me handoff names the chat for the question", async (t) => {
  t.check(extractSnippet("<question-handoff doc=\"_bookkeeping/questions/Talks_Guide.question.card\" title=\"Which talks &amp; why?\">\nFigure out the question at _bookkeeping/questions/Talks_Guide.question.card, which the person handed to you from the question card. Use the figure-it-out skill.\n</question-handoff>", 80), "Decide for me: Which talks & why?");
});

// A card button's press or an opener (plan:card-action-buttons) is the
// person's message: the snippet keeps its words, decoded, without the marker
// or the card path.
void test("A card message keeps its decoded words and drops the marker.", async (t) => {
  t.check(extractSnippet("<typed user=\"boxholder\"><card-message ref=\"/_content/Lesson.doc.card\">Read &amp; try &lt;3</card-message></typed>", 80), "Read & try <3");
  // Decoded after the shell tags are stripped, so a literal "<typed>" in the
  // words survives.
  t.check(extractSnippet("<typed><card-message ref=\"/L.doc.card\">Use &lt;typed&gt;</card-message></typed>", 80), "Use <typed>");
});
