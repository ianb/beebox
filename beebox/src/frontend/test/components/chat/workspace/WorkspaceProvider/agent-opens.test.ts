// # Which agent-open notes go stale
//
// A note (`bbx chat open`'s reason above a card) belongs to one conversation
// and one tab. When that conversation's tab is gone (closed or evicted), the
// note goes too; another conversation's notes are not touched, even for the
// same card path.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { staleNoteKeys } from "../../../../../src/components/chat/workspace/WorkspaceProvider/agent-opens.js";
import type { SidecarTab } from "../../../../../src/components/chat/sidecar-tabs.js";

const tab = (path: string): SidecarTab => ({ target: { path, viewer: null, params: {}, viewState: null }, label: path, pinned: false, lastActiveAt: 0 });

void test("only the current conversation's notes without a tab are stale", async (t) => {
  const keys = ["chat-a\n_content/Figure.doc.card", "chat-a\n_content/Gone.doc.card", "chat-b\n_content/Gone.doc.card"];
  t.check(staleNoteKeys(keys, { identity: "chat-a", tabs: { "_content/Figure.doc.card": tab("_content/Figure.doc.card") } }), [
    "chat-a\n_content/Gone.doc.card",
  ]);
});
