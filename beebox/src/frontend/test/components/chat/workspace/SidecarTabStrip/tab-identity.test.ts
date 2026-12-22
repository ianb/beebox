// # What a pinned sidecar tab shows (`tab-identity.ts`)
//
// A pinned tab is compact, so it shows one thing: its mark when that mark says
// which card it is, an abbreviation when it doesn't. The rule the boxholder asked
// for is browser-pinned-tab behavior plus a discriminator — and the discriminator
// is why ambiguity has to be defined carefully.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { abbreviateTitle, ambiguousMarks, pinnedFace, tabNames } from "../../../../../src/components/chat/workspace/SidecarTabStrip/tab-identity.js";

type PinnedSymbol = Parameters<typeof pinnedFace>[0]["symbol"];

function face(symbol: PinnedSymbol, { title, ambiguous }: { title: string; ambiguous: ReadonlySet<string> }) {
  return pinnedFace({ symbol, title, ambiguous });
}

// ## Abbreviating a title
//
// Initials of the first two words; a single word gives its first two graphemes.
// Both uppercased, so a strip of abbreviations reads as marks rather than as
// truncated prose.
void test("Initials of the first two words; a single word gives its first two graphemes.", async (t) => {
  t.check(
    [
      abbreviateTitle("Acids Bases Lesson Plan"),
      abbreviateTitle("Sourdough Bread"),
      abbreviateTitle("Bread"),
      abbreviateTitle("weekend errands"),
    ],
    ["AB", "SB", "BR", "WE"],
  );

  // Whitespace and empties do not produce junk.

  t.check([abbreviateTitle("   "), abbreviateTitle(""), abbreviateTitle("  Spaced   Out  ")], ["", "", "SO"]);

  // An emoji title abbreviates to the emoji itself rather than to half of one —
  // the same grapheme discipline as the glyph cap.

  t.check(abbreviateTitle("🍞 Bread Notes"), "🍞B");
});

// ## Which glyphs are ambiguous
//
// A glyph worn by two pinned tabs no longer says which card it is. One worn once
// does.
void test("A glyph worn by two pinned tabs no longer says which card it is.", async (t) => {
  const pinned = [
    { symbol: { glyph: "🍳" } },
    { symbol: { glyph: "🍳" } },
    { symbol: { glyph: "🍞" } },
    { symbol: null },
  ];
  t.check([...ambiguousMarks(pinned)], ["glyph:🍳"]);

  // Whole glyphs are compared, not first characters: an author who wrote two
  // different marks meant them to differ.

  t.check([...ambiguousMarks([{ symbol: { glyph: "🍞" } }, { symbol: { glyph: "🍞🥖" } }])], []);
});

// ## The face a pinned tab draws
//
// An unambiguous mark stands alone — this is the browser pinned tab.
void test("An unambiguous mark stands alone — this is the browser pinned tab.", async (t) => {
  const ambiguous = new Set(["glyph:🍳"]);

  t.check(face({ glyph: "🍞" }, { title: "Sourdough Bread", ambiguous }), { mark: { glyph: "🍞" }, abbreviation: null });

  // An ambiguous one keeps the mark and gains the discriminator, because dropping
  // the mark would be a worse answer than crowding it slightly.

  t.check(face({ glyph: "🍳" }, { title: "Weeknight Chili", ambiguous }), { mark: { glyph: "🍳" }, abbreviation: "WC" });

  // A card with no mark shows the abbreviation alone.

  t.check(face(null, { title: "Weekend Errands", ambiguous }), { mark: null, abbreviation: "WE" });

  t.check(face({ foreground: "#333" }, { title: "Weekend Errands", ambiguous }), { mark: null, abbreviation: "WE" });

  // An image mark stands alone when it is the only tab wearing that picture — but
  // `src` is only a path, so two cards CAN name the same image, and then it needs
  // the discriminator like any other repeated mark.

  t.check(face({ src: "_content/marks/bread.webp" }, { title: "Sourdough Bread", ambiguous }), { mark: { src: "_content/marks/bread.webp" }, abbreviation: null });

  t.check(face({ src: "_content/marks/bread.webp" }, { title: "Sourdough Bread", ambiguous: new Set(["src:_content/marks/bread.webp"]) }), { mark: { src: "_content/marks/bread.webp" }, abbreviation: "SB" });
});

void test("Two open cards with one title are named with their paths", async (t) => {
  const names = tabNames([{ path: "a/Soup.card", title: "Soup" }, { path: "b/Soup.card", title: "Soup" }, { path: "Bread.card", title: "Bread" }]);
  t.check([...names.values()], ["Soup (a/Soup.card)", "Soup (b/Soup.card)", "Bread"]);
});
