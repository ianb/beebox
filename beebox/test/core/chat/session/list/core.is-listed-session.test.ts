// # Whether one chat is listed, without listing the box
//
// `isListedSession` answers for one id what `listSessionEntries` answers for
// all of them, so a send can ask about its chat without enumerating the box
// (and, on a box with Codex enabled, without the Codex thread listing). The
// two must agree on which chats are listed.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { makeTmpBox, type TmpBox } from "../../../../helpers/test-helpers.js";
import { isListedSession, listSessionEntries } from "../../../../../src/core/chat/session/list/core.js";
import { getSessionLogPath } from "../../../../../src/core/chat/session/transcript-paths.js";
import { localOrigin } from "../../../../../src/core/chat/session/origin.js";

const LIVE = "11111111-1111-4111-8111-111111111111";
const NO_TRANSCRIPT = "33333333-3333-4333-8333-333333333333";
const NO_HUSK = "44444444-4444-4444-8444-444444444444";
const TWO_HUSKS = "55555555-5555-4555-8555-555555555555";

async function writeHusk(box: TmpBox, { name, session, contextDir }: { name: string; session: string; contextDir?: string }) {
  const here = await localOrigin();
  const bound = contextDir === undefined ? "" : `context-dir: ${contextDir}\n`;
  await writeFile(box.path(`_content/chat/web/${name}.chat.card`), `---\nsession: ${session}\norigin: ${here.id}\norigin-name: ${here.name}\n${bound}---\n`);
}

async function writeTranscript(box: TmpBox, { sessionId, cwd }: { sessionId: string; cwd?: string }) {
  const logPath = getSessionLogPath(cwd ?? box.root, sessionId);
  await mkdir(dirname(logPath), { recursive: true });
  await writeFile(logPath, "{}\n");
}

void test("A chat is listed alone exactly when the listing would include it", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await mkdir(box.path("_content/chat/web"), { recursive: true });
  await mkdir(box.path("_content/notes"), { recursive: true });
  await writeHusk(box, { name: "2026-12-09_11111111", session: LIVE });
  await writeHusk(box, { name: "2026-12-09_33333333", session: NO_TRANSCRIPT });
  await writeTranscript(box, { sessionId: LIVE });
  // A transcript with no husk is not a listed chat either.
  await writeTranscript(box, { sessionId: NO_HUSK });
  // Two husks for one id: the one at the conventional name is bound where no
  // transcript is; a renamed one is bound where the transcript is. The listing
  // includes the chat, so the single-chat answer must too.
  await writeHusk(box, { name: "2026-12-09_55555555", session: TWO_HUSKS });
  await writeHusk(box, { name: "renamed-chat", session: TWO_HUSKS, contextDir: "_content/notes" });
  await writeTranscript(box, { sessionId: TWO_HUSKS, cwd: box.path("_content/notes") });

  const listed = new Set((await listSessionEntries(box.root)).map((entry) => entry.sessionId));
  const ids = [LIVE, NO_TRANSCRIPT, NO_HUSK, TWO_HUSKS];
  const alone = [];
  for (const id of ids) alone.push(await isListedSession(box.root, id));
  t.check({ listed: ids.map((id) => listed.has(id)), alone }, {
    listed: [true, false, false, true],
    alone: [true, false, false, true],
  });
});
