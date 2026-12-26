// A conversation's settings reach a page by reading them and by
// `chat-features-changed` pushes. A read that started before a push must not
// put the old settings back, and a socket reconnect reads them again, because a
// push sent while the socket was down is not replayed.
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../../../helpers/dom-harness.js";
import { act, createElement as h, type ReactNode } from "react";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import type * as Model from "../../../../../src/components/chat/everywhere/InteractiveChat/use-chat-model.js";
import type * as Ws from "../../../../../src/components/chat/everywhere/InteractiveChat/ws.js";
import { createAudioOverlayStore } from "../../../../../src/components/chat/audio-overlay-store.js";

type Features = Record<string, string>;
type Hook = ReturnType<typeof Model.useChatModelFeatures>;

/** The hook on a page, with each settings read answered by the test. */
async function settingsPage(t: Test) {
  const reads: Array<{ sessionId: string; answer: (features: Features) => Promise<void> }> = [];
  const { useChatModelFeatures } = await t.mockImport<typeof Model>(
    "../../../../../src/components/chat/everywhere/InteractiveChat/use-chat-model.ts",
    { "../../../../../src/api.ts": {
      getChatStatus: () => new Promise(() => {}),
      getNewChatFeatures: () => new Promise(() => {}),
      setChatModel: () => new Promise(() => {}),
      setDefaultChatModel: () => new Promise(() => {}),
      getChatFeatures: ({ sessionId }: { sessionId: string }) => new Promise((resolve) => {
        reads.push({ sessionId, answer: (features) => act(async () => { resolve({ features }); }) });
      }),
    } },
  );
  const page: { hook: Hook | null } = { hook: null };
  function Host({ sessionId }: { sessionId: string }): ReactNode {
    page.hook = useChatModelFeatures({ sessionId, groupCount: 0, contextDir: null });
    return null;
  }
  const view = await mount(h(Host, { sessionId: "a" }));
  t.teardown(() => view.unmount());
  return {
    reads,
    strip: () => page.hook?.chatFeatures["strip"],
    push: (features: Features) => act(async () => { page.hook?.setChatFeatures(features); }),
    reconnect: () => act(async () => { page.hook?.resyncChatFeatures(); }),
    open: (sessionId: string) => view.rerender(h(Host, { sessionId })),
  };
}

void test("a read that started before a push does not undo it", async (t) => {
  const page = await settingsPage(t);
  await page.push({ strip: "new" });
  await page.reads[0]?.answer({ strip: "old" });
  t.check(page.strip(), "new");
});

void test("a reconnect read applies, and the older read landing after it does not", async (t) => {
  const page = await settingsPage(t);
  await page.reconnect();
  await page.reads[1]?.answer({ strip: "new" });
  await page.reads[0]?.answer({ strip: "old" });
  t.check(page.strip(), "new");
});

void test("a read for the conversation the person left does not land in the next one", async (t) => {
  const page = await settingsPage(t);
  await page.open("b");
  await page.reads[0]?.answer({ strip: "of a" });
  const beforeB = page.strip();
  await page.reads[1]?.answer({ strip: "of b" });
  t.check({ asked: page.reads.map((read) => read.sessionId), beforeB, after: page.strip() }, { asked: ["a", "b"], beforeB: undefined, after: "of b" });
});

void test("each socket connect reads the settings again", async (t) => {
  let connect: (() => void) | undefined;
  const { useChatWs } = await t.mockImport<typeof Ws>(
    "../../../../../src/components/chat/everywhere/InteractiveChat/ws.ts",
    { "../../../../../src/hooks/useBusSubscription.ts": { useBusSubscription: (opts: { onConnect?: () => void }) => {
      connect = opts.onConnect;
      return { connected: true };
    } } },
  );
  t.capture(console, "warn");
  t.capture(console, "debug");
  t.capture(globalThis, "fetch", () => Promise.resolve(new Response("{}")));
  let resyncs = 0;
  const nothing = (): void => {};
  const audioOverlayStore = createAudioOverlayStore();
  function Host(): ReactNode {
    useChatWs({
      sessionId: "a", currentUser: null, isStreaming: false, send: nothing, fetchSchedules: nothing, setChatFeatures: nothing,
      onTaskEvent: nothing, onTaskLevel: nothing, resyncTasks: nothing, resyncChatFeatures: () => { resyncs += 1; },
      onCaptureStatus: nothing, onScreenshotRequest: nothing, onOpenCardRequest: nothing, audioOverlayStore,
    });
    return null;
  }
  const view = await mount(h(Host));
  t.teardown(() => view.unmount());
  await act(async () => { connect?.(); });
  t.check(resyncs, 1);
});
