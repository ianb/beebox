// # The box's instructions as system-prompt text
//
// On Claude, a chat or a run carries the box root's `AGENTS.md`, with its
// includes, in the system prompt, where every session of the box shares one
// cached copy. `loadBoxInstructions` builds that text. When it cannot, it
// returns null, and Claude Code loads the file itself.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { rm, symlink } from "node:fs/promises";
import { makeTmpBox } from "../../helpers/test-helpers.js";
import { loadBoxInstructions } from "../../../src/core/agent/box-instructions.js";
import { boxSessionSettings } from "../../../src/core/agent/box-session-settings.js";
import { composeRunText } from "../../../src/core/agent/invoke/run-text.js";

// The root file's own words come first, then each include under its path.
void test("The root file's words and each include arrive", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("AGENTS.md", "@guide.md\n@_content/brief.md\n\nHouse rule: be brief.\n");
  await box.write("guide.md", "Guide text.\n");
  await box.write("_content/brief.md", "Briefing text.\n");
  t.check(await loadBoxInstructions(box.root), `# This box's instructions

What follows is the box's root instruction file and the files it includes. Follow it exactly; it overrides your defaults. An instruction file in a folder below the root applies to work in that folder, and wins there.

<!-- AGENTS.md -->
House rule: be brief.

<!-- beebox include: guide.md -->
Guide text.

<!-- beebox include: _content/brief.md -->
Briefing text.`);
});

// Nothing to say, or an include that leaves the box by path or by symlink: the
// harness loads the file and applies its own rule for the include.
void test("An empty or unsafe root file is left to the harness", async (t) => {
  const box = await makeTmpBox();
  const outside = await makeTmpBox();
  t.teardown(async () => {
    await box.cleanup();
    await outside.cleanup();
  });
  await rm(box.path("AGENTS.md"), { force: true });
  t.check(await loadBoxInstructions(box.root), null);

  await box.write("AGENTS.md", "@../outside.md\n");
  t.check(await loadBoxInstructions(box.root), null);

  await outside.write("secret.md", "host secret\n");
  await symlink(outside.path("secret.md"), box.path("notes.md"));
  await box.write("AGENTS.md", "@notes.md\n");
  t.check(await loadBoxInstructions(box.root), null);
});

// With the text in the system prompt, the root file is excluded so that it does
// not load twice, and the working subagent, which does not see its parent's
// system prompt, gets the text. Without it, neither happens.
void test("The session excludes the root file exactly when it has its text", async (t) => {
  const access = (instructions: string | null) => {
    const { settings, agents } = boxSessionSettings({ boxRoot: "/srv/box", loadBoxContext: true, instructions });
    const excludes = typeof settings === "object" ? settings.claudeMdExcludes ?? [] : [];
    return {
      rootFiles: excludes.filter((path) => path.startsWith("/srv/box/")),
      subagentHasText: agents?.["general-purpose"]?.prompt.includes("BOX TEXT") ?? false,
    };
  };
  t.check(access("BOX TEXT"), { rootFiles: ["/srv/box/CLAUDE.md", "/srv/box/AGENTS.md"], subagentHasText: true });
  t.check(access(null), { rootFiles: [], subagentHasText: false });
});

// ## What every job shares stays apart from what is this job's
//
// The system prompt of two different jobs is the same text, so the second reads
// the first one's cache. The job's own instructions go first in its message.
void test("Two jobs of one box have the same system prompt", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("AGENTS.md", "House rule: be brief.\n");
  const first = await composeRunText({ boxRoot: box.root, systemPrompt: "Run card: one", prompt: "Go." });
  const second = await composeRunText({ boxRoot: box.root, systemPrompt: "Run card: two", prompt: "Go." });
  t.check({ same: first.system === second.system, hasBox: first.system.includes("House rule"), hasJob: first.system.includes("Run card") }, {
    same: true,
    hasBox: true,
    hasJob: false,
  });
  t.check(first.prompt, "<instructions>\nRun card: one\n</instructions>\n\nGo.");
});

// A resumed session has them already; an audit that stands in for a chat, and a
// pass without box context, keep theirs in the system prompt.
void test("The caller's instructions are placed once", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("AGENTS.md", "House rule: be brief.\n");
  const base = { boxRoot: box.root, systemPrompt: "Standing text", prompt: "Go." };
  const place = async (extra: { systemPromptSent?: boolean; keepSystemPrompt?: boolean; loadBoxContext?: boolean }) => {
    const text = await composeRunText({ ...base, ...extra });
    return [text.system.includes("Standing text"), text.prompt.includes("Standing text"), text.instructions !== null];
  };
  t.check(await place({}), [false, true, true]);
  t.check(await place({ systemPromptSent: true }), [false, false, true]);
  t.check(await place({ keepSystemPrompt: true }), [true, false, true]);
  t.check(await place({ loadBoxContext: false }), [true, false, false]);
});
