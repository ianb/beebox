// # Words after the wake phrase
//
// A wake that nobody follows with words is a false one, and its dictation ends.
// The phrase itself, whole or cut at its start, is not words.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { saidMoreThanPhrase } from "../../../../src/lib/audio/wake-word/wake.js";

void test("the phrase alone, in any piece of it, is nothing more", async (t) => {
  const heard = ["", "Hey, potato.", "Potato!", "tato", "[…]"];
  t.check(heard.map((text) => saidMoreThanPhrase(text, "hey potato")), [false, false, false, false, false]);
});

void test("any other word counts, also a short one", async (t) => {
  const heard = ["Potato, add rice", "stop", "Tato. No."];
  t.check(heard.map((text) => saidMoreThanPhrase(text, "hey potato")), [true, true, true]);
});
