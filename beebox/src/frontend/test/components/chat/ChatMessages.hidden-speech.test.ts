// # Speech inside hidden text, and inside a callout
//
// `{% redacted %}…{% /redacted %}` hides text until a tap. A `<speech>` chunk
// inside it used to be cut out of the hidden text, shown, and spoken. A
// `<speech>` inside a callout was numbered by playback but not by the view, so
// the playing highlight landed one chunk late after it
// (issue 2026-11-27-speech-in-hidden-text-or-callout).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantMessage } from "../../../src/components/chat/ChatMessages/view.js";
import { visibleStreamText } from "../../../src/components/chat/everywhere/InteractiveChat/message-items.js";
import { BoxSlugProvider } from "../../../src/lib/box-slug.js";
import { countClosedSpeech } from "../../../src/lib/audio/hidden-speech.js";
import { hasAssistantSpeech, parseAllSpeechTags, splitSpeechParts } from "../../../src/lib/audio/speech-parsing/parse.js";

globalThis.React = React;

const spoken = (text: string) => parseAllSpeechTags(text).map((segment) => segment.text);

/** What the message shows, in order: hidden spans, the playing mark, and the sentences. */
function rendered(text: string, playing: number) {
  const html = renderToStaticMarkup(React.createElement(BoxSlugProvider, {
    boxSlug: "test1",
    children: React.createElement(AssistantMessage, {
      entries: [{ type: "assistant", uuid: "a1", timestamp: "2026-11-27T10:00:00.000Z", content: [{ type: "text", text }] }],
      speechSegmentStates: { [playing]: "playing" },
    }),
  }));
  return html.match(/aria-label="Redacted[^"]*"|data-speech-state="[^"]*"|>(?:42|Ready\?|Now you\.|Read this\.|Next\.)</g);
}

const HIDDEN = "<speech>Ready?</speech>\n\n{% redacted %}<speech>42</speech>{% /redacted %}\n\n<speech>Now you.</speech>";

void test("a chunk inside hidden text is not spoken, and the chunks around it keep their numbers", async (t) => {
  t.check(spoken(HIDDEN), ["Ready?", "Now you."]);
  t.check(splitSpeechParts(HIDDEN).map((part) => part.type === "speech" ? `${String(part.index)} ${part.segment.text}` : part.text.trim()), [
    "0 Ready?", "{% redacted %}<speech>42</speech>{% /redacted %}", "1 Now you.",
  ]);
  t.check(hasAssistantSpeech("{% redacted %}<speech>42</speech>{% /redacted %}"), false);
});

// Playback counts close tags as the reply streams in. Until the hidden span
// closes, it hides through the end.
void test("while streaming, a hidden chunk never counts as finished speech", async (t) => {
  const at = (end: string) => countClosedSpeech(HIDDEN.slice(0, HIDDEN.indexOf(end) + end.length));
  t.check([at("Ready?</speech>"), at("42</speech>"), at("Now you.</speech>")], [1, 1, 2]);
});

// The live bubble shows text up to the last finished tag. The end of a hidden
// chunk is not such a place: cut there, the hidden span would be left open.
void test("while streaming, the visible text never stops inside a hidden span", async (t) => {
  const stream = (streamText: string) => visibleStreamText({ streamText, streamTools: [] });
  t.check(stream("<speech>Ready?</speech> {% redacted %}<speech>42</speech> or"), "<speech>Ready?</speech>");
});

void test("hidden text opened inside a chunk hides only the rest of that chunk", async (t) => {
  t.check(spoken("<speech>It is {% redacted %}42</speech> <speech>Next.</speech>"), ["It is", "Next."]);
});

void test("the hidden chunk renders hidden, and the highlight lands on the chunk that plays", async (t) => {
  t.check(rendered(HIDDEN, 1), [
    ">Ready?<", "aria-label=\"Redacted — tap to reveal\"", ">42<", "data-speech-state=\"playing\"", ">Now you.<",
  ]);
});

void test("a chunk inside a callout counts, so the highlight after it is not one late", async (t) => {
  t.check(rendered("<callout context=\"Note\"><speech>Read this.</speech></callout>\n\n<speech>Next.</speech>", 1), [
    ">Read this.<", "data-speech-state=\"playing\"", ">Next.<",
  ]);
});

// A self-closing tag opens no chunk: hidden text after it is still hidden, and
// later chunks keep their numbers.
void test("a self-closing speech tag does not expose the hidden text after it", async (t) => {
  t.check(hasAssistantSpeech("<speech />{% redacted %}<speech>42</speech>{% /redacted %}"), false);
  t.check(spoken("<speech />{% redacted %}<speech>42</speech>{% /redacted %} <speech>Next.</speech>"), ["Next."]);
});
