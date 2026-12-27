// # Hidden text over several paragraphs, and across a tool call
//
// Markdown ends an inline marker with its paragraph, so the rest of the hidden
// text showed (issue 2026-12-26-hidden-text-over-paragraphs-shows-the-rest).

// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../helpers/dom-harness.js";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { createElement as h } from "react";
import { AssistantMessage } from "../../../src/components/chat/ChatMessages/view.js";
import { BoxSlugProvider } from "../../../src/lib/box-slug.js";
import { stripStructuredOutputTags } from "../../../src/lib/structured-output-parsing.js";

/** The message with every hidden part cut out: what a person reads before a tap. */
async function readable(t: Test, ...blocks: string[]): Promise<string> {
  const content = blocks.flatMap((text, i) => [
    ...(i === 0 ? [] : [{ type: "tool_use" as const, toolName: "Bash", toolId: `t${String(i)}`, input: {} }]),
    { type: "text" as const, text },
  ]);
  const view = await mount(h(BoxSlugProvider, {
    boxSlug: "test1",
    children: h(AssistantMessage, {
      entries: [{ type: "assistant", uuid: "a1", timestamp: "2026-11-27T10:00:00.000Z", content }],
    }),
  }));
  t.teardown(() => view.unmount());
  const host = document.createElement("div");
  host.innerHTML = view.container.innerHTML;
  for (const hidden of host.querySelectorAll("[aria-label^=Redacted], style")) hidden.replaceWith(" ");
  return (host.textContent ?? "").replaceAll(/\s+/g, " ").trim();
}

void test("hidden text that runs past its first paragraph stays hidden", async (t) => {
  t.check(await readable(t, "So: {% redacted %}The answer is\n\nforty-two.{% /redacted %} Your turn."), "So: Your turn.");
  t.check(await readable(t, "So: {% redacted %}The answers are\n- forty\n- two{% /redacted %} Your turn."), "So: Your turn.");
  t.check(await readable(t, "- One\n- {% redacted %}Two\n\n  forty-two{% /redacted %}\n\nYour turn."), "One Your turn.");
  t.check(await readable(t, "{% redacted %}\nForty\n\ntwo.{% /redacted %} Your turn."), "Your turn.");
  // Never closed: hidden to the end.
  t.check(await readable(t, "So: {% redacted %}forty\n\ntwo."), "So:");
  // Hidden words in one paragraph stay in their sentence.
  t.check(stripStructuredOutputTags("It is {% redacted %}forty\ntwo{% /redacted %} today."), "It is {% redacted %}forty\ntwo{% /redacted %} today.");
});

// A tool call splits a reply into blocks that are drawn separately.
void test("hidden text that runs across a tool call stays hidden", async (t) => {
  const shown = await readable(
    t,
    "<speech>Ready?</speech> {% redacted %}Secret one.",
    "Secret two. <callout context=\"Secret three\">Forty-two.</callout>",
    "<speech>Secret four.</speech> {% /redacted %} Your turn. <callout context=\"Note\">Go.</callout>",
  );
  t.check(shown.match(/ready\?|your turn\.|go\.|secret|forty/gi), ["Ready?", "Your turn.", "Go."]);
});
