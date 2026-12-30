// A link names a card's view by file name (`?view=board-compact`). Links saved
// earlier name it by title, and a built-in by its own name.
import "../../helpers/dom-harness.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { cardRenderers, chooseRenderer } from "../../../src/components/FileView/view-choice.js";

const builtins = ["Card", "Source"].map((name, index) => ({ name, Component: () => null, priority: 30 - index }));
const board = { slug: "board", name: "Porch board" };
const compact = { slug: "board-compact", name: "Compact" };

void test("a card offers its box views, and a name picks one", (t) => {
  const renderers = cardRenderers({ preferred: board, others: [compact] }, builtins);
  t.check(renderers.map((r) => r.name), ["board", "board-compact", "Card", "Source"]);
  const pick = (requested: string | null) => {
    const { active, missing } = chooseRenderer(renderers, { requested, listed: true });
    return [active?.name, missing?.name ?? null];
  };
  t.check(pick(null), ["board", null]);
  t.check(pick("board-compact"), ["board-compact", null]);
  t.check(pick("Porch board"), ["board", null]);
  t.check(pick("Source"), ["Source", null]);
  t.check(pick("board-wide"), ["board", "board-wide"]);
  // A box view with a built-in's title does not take over its links.
  const titled = cardRenderers({ preferred: board, others: [{ slug: "raw", name: "Source" }] }, builtins);
  t.check(chooseRenderer(titled, { requested: "Source", listed: true }).active?.view, undefined);
  t.end();
});

void test("with only a trial view the built-in display stays the default", (t) => {
  t.check(cardRenderers({ preferred: null, others: [compact] }, builtins).map((r) => r.name), ["Card", "Source", "board-compact"]);
  t.check(cardRenderers(null, builtins).map((r) => r.name), ["Card", "Source"]);
  // Before the listing arrives nothing is called missing.
  t.check(chooseRenderer(builtins, { requested: "board", listed: false }), { active: builtins[0], missing: null });
  t.end();
});
