// # Reading `<card-message>`
//
// plan:card-action-buttons. The marker a card press puts inside `<typed>`;
// its words and ref are XML-escaped on the wire and decoded here.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { unwrapCardMessages, wholeCardMessage } from "../../src/shared/card-message.js";

// A marker that is the whole body is a press; one inside other words is not,
// so a Resend of mixed prose keeps the prose.
void test("wholeCardMessage reads a whole-body marker and refuses one inside other words.", async (t) => {
  t.check(wholeCardMessage(' <card-message ref="/_content/C# &quot;1&quot;.doc.card">B &amp; C</card-message>\n'), { ref: "/_content/C# \"1\".doc.card", text: "B & C" });
  t.check(wholeCardMessage('Did you mean <card-message ref="/L.doc.card">B</card-message>?'), null);
  // Two markers with words between are not one press (the words are escaped,
  // so a real body never holds `<`).
  t.check(wholeCardMessage('<card-message ref="/A.doc.card">B</card-message> then <card-message ref="/C.doc.card">D</card-message>'), null);
});

void test("unwrapCardMessages keeps each marker's decoded words in place.", async (t) => {
  t.check(unwrapCardMessages('I said <card-message ref="/L.doc.card">&lt;B&gt;</card-message> and meant it'), "I said <B> and meant it");
});
