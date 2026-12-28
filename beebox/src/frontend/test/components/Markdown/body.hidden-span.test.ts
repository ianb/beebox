// # Hidden text over several paragraphs of a card body
//
// Markdown ends an inline `{% redacted %}` with its paragraph, so the rest of
// the hidden text showed (issue 2026-12-26-hidden-text-over-paragraphs-shows-the-rest).
// The shared parser breaks lines around the markers. A todo is addressed by its
// line in the file, so these tests tick each rendered todo as the server does:
// it must find the same todo at that address, then edits the file there.

// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../helpers/dom-harness.js";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { createElement as h } from "react";
import { Markdown } from "../../../src/components/Markdown/body.js";
import { BoxSlugProvider } from "../../../src/lib/box-slug.js";
import { extractBodyTodos } from "../../../../core/todo/extract/body.js";
import { setTodoStatus } from "../../../../core/todo/set-status.js";

const FRONTMATTER = "---\ntitle: Quiz\n---\n";

async function render(t: Test, body: string): Promise<HTMLElement> {
  const view = await mount(h(BoxSlugProvider, {
    boxSlug: "test1",
    children: h(Markdown, { prose: "block", onNavigate: () => {}, card: { path: "Quiz.doc.card", bodyLineOffset: 3 }, children: body }),
  }));
  t.teardown(() => view.unmount());
  return view.container;
}

/** What a person reads before a tap: the body with every hidden part cut out. */
async function readable(t: Test, body: string): Promise<string> {
  const host = document.createElement("div");
  host.innerHTML = (await render(t, body)).innerHTML;
  for (const hidden of host.querySelectorAll("[aria-label^=Redacted], style")) hidden.replaceWith(" ");
  return (host.textContent ?? "").replaceAll(/\s+/g, " ").trim();
}

/** Tick each rendered todo at the locator it carries; the words of the todo each tick marked done. */
async function ticked(t: Test, body: string): Promise<(string | undefined)[]> {
  const container = await render(t, body);
  const collected = extractBodyTodos({ relPath: "Quiz.doc.card", bodyText: body, lineOffset: 3 });
  const rendered = [...container.querySelectorAll("[data-todo-locator]")].map((el) => el.getAttribute("data-todo-locator"));
  t.check(rendered, collected.ok ? collected.items.map(({ locator }) => locator.kind === "body" ? [locator.line, locator.nth].filter(Boolean).join("#") : null) : [collected.message]);
  return [...container.querySelectorAll("[data-todo-locator]")].map((el) => {
    const [line, nth] = (el.getAttribute("data-todo-locator") ?? "").split("#").map(Number);
    const locator = { kind: "body" as const, line: line ?? 0, ...(nth === undefined ? {} : { nth }) };
    const file = setTodoStatus(FRONTMATTER + body, { locator, status: "done" });
    return /{% todo status="done" %}([^{]*)/.exec(file)?.[1];
  });
}

void test("every paragraph of the hidden text is hidden", async (t) => {
  t.check(await readable(t, "So: {% redacted %}The answer is\n\nforty-two.{% /redacted %} Your turn."), "So: Your turn.");
  t.check(await readable(t, "- One\n- {% redacted %}Two\n\n  forty-two{% /redacted %}\n\nYour turn."), "One Your turn.");
});

void test("a todo before, inside or after the hidden text ticks its own line", async (t) => {
  t.check(await ticked(t, [
    "{% todo %}before{% /todo %} and {% redacted %}the {% todo %}same line{% /todo %}",
    "",
    "{% todo %}inside{% /todo %} and {% todo %}inside too{% /todo %}",
    "",
    "last{% /redacted %} then {% todo %}after the close{% /todo %}",
    "",
    "- {% todo %}after{% /todo %}",
  ].join("\n")), ["before", "same line", "inside", "inside too", "after the close", "after"]);
});

// A todo is addressed by its paragraph's first line, and the break can start a
// paragraph partway down the written one.
void test("a todo in hidden text that opens partway down a paragraph ticks its own line", async (t) => {
  t.check(await ticked(t, "{% todo %}first{% /todo %}\nx {% redacted %}y {% todo %}second{% /todo %}\n\nz{% /redacted %}"), ["first", "second"]);
});

// `data-line` is how a link to a section finds its heading.
void test("a heading after the hidden text keeps its line", async (t) => {
  const container = await render(t, "{% redacted %}a\n\nb{% /redacted %}\n\n## After");
  t.check(container.querySelector("h2")?.getAttribute("data-line"), "5");
});
