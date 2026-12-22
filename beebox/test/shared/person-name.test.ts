// # The name shown for a person known by email

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { personName } from "../../src/shared/person-name.js";

void test("a display name is kept; a missing one, or the email itself, gives the part before the @", async (t) => {
  const email = "idris.okafor@example.com";
  t.check(personName({ email, name: "Idris Okafor" }), "Idris Okafor");
  t.check(personName({ email, name: null }), "idris.okafor");
  t.check(personName({ email, name: "" }), "idris.okafor");
  t.check(personName({ email, name: email }), "idris.okafor");
  t.check(personName({ email, name: "Idris.Okafor@example.com" }), "idris.okafor");
  // Another address used as a name is not this person's email, so it stays.
  t.check(personName({ email, name: "front-desk@example.com" }), "front-desk@example.com");
  // Nothing before the @ to show.
  t.check(personName({ email: "@example.com", name: null }), "@example.com");
});
