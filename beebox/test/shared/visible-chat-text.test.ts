/** Which of the agent's text counts as words the person can see. */

import { test } from "tap";
import { visibleText } from "../../src/shared/visible-chat-text.js";

void test("tags the chat page does not draw as words are not visible", async (t) => {
  // An ack is a chip, whatever its spelling and even with a detail inside.
  t.check(visibleText('<ack kind="edited" ref="/a.md">tightened it</ack><no-response/><created ref="/b.md">b</created>'), "");
  // Speech and callouts are drawn, without their tags.
  t.check(visibleText('<speech instructions="soft">Three are due.</speech>\n<callout context="due">Rent</callout>'), "Three are due.\nRent");
  // While a reply streams, a tag or an ack may be only half there.
  t.check(visibleText('Added. <ack kind="edi'), "Added.");
  t.check(visibleText('<ack kind="edited">tighte'), "");
});
