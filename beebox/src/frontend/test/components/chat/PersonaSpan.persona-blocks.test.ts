// # Persona blocks in an assistant message
//
// `<persona name="…">` marks a run of a reply as one role's words. The chat
// draws it as a block: the name above, a rule down the left, text and spoken
// chunks inside. The tag is display only; speech keeps its own voice. Splitting
// is covered in `test/shared/persona-tags.test.ts`. See
// plan:chat-persona.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantMessage } from "../../../src/components/chat/ChatMessages/view.js";
import { PersonaSpan } from "../../../src/components/chat/PersonaSpan.js";
import { BoxSlugProvider } from "../../../src/lib/box-slug.js";
import { SpeechChunk } from "../../../src/components/chat/SpeechChunk.js";
import { stripSpeechTags } from "../../../src/components/chat/message-parsing.js";
import { visibleStreamText } from "../../../src/components/chat/everywhere/InteractiveChat/message-items.js";
import { parseAllSpeechTags } from "../../../src/lib/audio/speech-parsing/parse.js";

globalThis.React = React;

// ## The block
void test("A named block shows the name above its content", async (t) => {
  t.check(
    renderToStaticMarkup(React.createElement(PersonaSpan, { name: "Fruit seller", children: "Buenos días." })),
    "<div data-persona=\"Fruit seller\" class=\"my-2 border-l-2 border-warm-300 border-solid pl-3 pr-2 py-1 rounded-r-md\"><div class=\"-ml-1 text-[0.625rem] font-semibold uppercase tracking-wide text-card-soft mb-0.5\">Fruit seller</div>Buenos días.</div>",
  );
});

void test("A block with no name shows no label", async (t) => {
  t.check(
    renderToStaticMarkup(React.createElement(PersonaSpan, { name: undefined, children: "Buenos días." })),
    "<div data-persona=\"\" class=\"my-2 border-l-2 border-warm-300 border-solid pl-3 pr-2 py-1 rounded-r-md\">Buenos días.</div>",
  );
});

// ## A spoken chunk inside a block
//
// The block draws the rule, so an idle chunk draws none and sits on the
// block's rule. The playing state still shows on the chunk.
void test("An idle spoken chunk inside a block has no rule of its own", async (t) => {
  t.check(
    renderToStaticMarkup(React.createElement(SpeechChunk, { inPersona: true, children: "Hola." })),
    "<div class=\"border-l-2 pl-3 pr-2 py-1 rounded-r-md transition-colors duration-500 ease-out -ml-[14px] -mr-2 border-transparent border-solid bg-transparent\">Hola.</div>",
  );
});

void test("A playing spoken chunk inside a block keeps the playing style", async (t) => {
  t.check(
    renderToStaticMarkup(React.createElement(SpeechChunk, { inPersona: true, state: "playing", children: "Hola." })),
    "<div data-speech-state=\"playing\" class=\"border-l-2 pl-3 pr-2 py-1 rounded-r-md transition-colors duration-500 ease-out -ml-[14px] -mr-2 border-primary border-solid bg-white/25\"><span class=\"sr-only\">Speech audio is playing.</span>Hola.</div>",
  );
});

// ## Prose never shows the raw tag
//
// Every prose path strips the shells: a stray close, a span that was not split
// because it sits in hidden text, a persona opened inside another.
void test("Persona shells are stripped from prose, and similar tag names are kept", async (t) => {
  t.check(stripSpeechTags("<persona name=\"Teacher\">Use usted.</persona> Done.</persona>"), "Use usted. Done.");
  t.check(stripSpeechTags("The <personality> card sets the voice."), "The <personality> card sets the voice.");
});

// ## Speech is unchanged by a persona around it
//
// Playback reads `parseAllSpeechTags`. A persona shell adds nothing to a
// segment: no name, no voice.
void test("Speech inside a persona keeps only its own attributes", async (t) => {
  t.check(
    parseAllSpeechTags("<persona name=\"Seller\"><speech voice=\"onyx\">Hola.</speech>\n\nHello.<speech>Adiós.</speech></persona>"),
    [
      { text: "Hola.", instructions: undefined, emotion: undefined, voice: "onyx", overrideInstructions: undefined, name: undefined, displayText: "Hola.", hasTextBefore: true },
      { text: "Adiós.", instructions: undefined, emotion: undefined, voice: undefined, overrideInstructions: undefined, name: undefined, displayText: "Adiós.", hasTextBefore: true },
    ],
  );
});

// ## While the turn streams
//
// The live bubble shows text up to the last safe boundary. A finished persona
// block is one, so the block shows without waiting for a blank line.
void test("A finished block shows while the turn streams", async (t) => {
  const stream = (streamText: string) => visibleStreamText({ streamText, streamTools: [] });
  t.check(stream("<persona name=\"Teacher\">Use hola."), "");
  t.check(stream("<persona name=\"Teacher\">Use hola.</persona> Next"), "<persona name=\"Teacher\">Use hola.</persona>");
  // A spoken line shows at `</speech>`, inside a block that is still open.
  t.check(stream("<persona name=\"Seller\"><speech>Hola.</speech>\n\nHel"), "<persona name=\"Seller\"><speech>Hola.</speech>");
});

// ## The playing highlight inside a block
//
// Playback names a spoken chunk by its position in the whole message. A block
// must not shift that count: here the second chunk (index 1) is the seller's
// line, after Bob's line outside the block.
void test("The playing state lands on the right spoken line inside a block", async (t) => {
  const text = "<speech name=\"Bob\">Hi.</speech>\n\n<persona name=\"Seller\"><speech>Hola.</speech>\n\nHello.</persona>";
  const html = renderToStaticMarkup(React.createElement(BoxSlugProvider, {
    boxSlug: "test1",
    children: React.createElement(AssistantMessage, {
      entries: [{ type: "assistant", uuid: "a1", timestamp: "2026-11-27T10:00:00.000Z", content: [{ type: "text", text }] }],
      speechSegmentStates: { 1: "playing" },
    }),
  }));
  t.check(html.match(/data-persona="[^"]*"|data-speech-state="[^"]*"|>(?:Bob|Seller|Hi\.|Hola\.|Hello\.)</g), [
    ">Bob<", ">Hi.<", "data-persona=\"Seller\"", ">Seller<", "data-speech-state=\"playing\"", ">Hola.<", ">Hello.<",
  ]);
});
