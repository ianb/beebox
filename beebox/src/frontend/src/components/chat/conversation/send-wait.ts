/**
 * The one send that is waiting for uploads to finish.
 *
 * Every live send of the composer's draft (typed, tapped during dictation,
 * spoken) waits here, so there is at most one, and the composer can say that
 * it is waiting and offer to take it back. The slot is held until the uploads
 * end; each caller then reads the draft and commits it without another wait.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toastError } from "../../ui/toast-store";

/** A wait shorter than this shows nothing: an ordinary small file lands first. */
const SHOW_AFTER_MS = 400;

export interface WaitingSend {
  readonly cancel: () => void;
}

/** The person took the waiting message back. */
export class SendCanceledError extends Error {
  constructor() {
    super("The waiting message was taken back.");
    this.name = "SendCanceledError";
  }
}

/** Another message of this draft is already waiting. */
export class AnotherSendWaitingError extends Error {
  constructor() {
    super("Another message is waiting for its uploads.");
    this.name = "AnotherSendWaitingError";
  }
}

/** The uploads need longer than this send can wait. */
export class UploadsOutlastSendError extends Error {
  constructor() {
    super("The uploads are taking longer than this message can wait.");
    this.name = "UploadsOutlastSendError";
  }
}

/** Report a refused send, unless the person took it back or it joined the waiting one. */
export function toastRefusedSend(message: string, error: unknown): void {
  if (error instanceof SendCanceledError || error instanceof AnotherSendWaitingError || error instanceof UploadsOutlastSendError) return;
  toastError(message, { cause: error });
}

export interface SendWait {
  get: () => WaitingSend | null;
  subscribe: (listener: () => void) => () => void;
  /** Resolves when `uploads` does. Rejects if canceled, after `limitMs`, or if a send already waits. */
  wait: (opts: { uploads: () => Promise<void>; limitMs?: number | undefined }) => Promise<void>;
}

export function createSendWait(): SendWait {
  let waiting: WaitingSend | null = null;
  const listeners = new Set<() => void>();
  const set = (next: WaitingSend | null): void => {
    waiting = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => waiting,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    wait: async ({ uploads, limitMs }) => {
      if (waiting !== null) throw new AnotherSendWaitingError();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const canceled = new Promise<never>((_resolve, reject) => {
        if (limitMs !== undefined) timer = setTimeout(() => { reject(new UploadsOutlastSendError()); }, limitMs);
        set({ cancel: () => { reject(new SendCanceledError()); } });
      });
      try {
        await Promise.race([uploads(), canceled]);
      } finally {
        clearTimeout(timer);
        set(null);
      }
    },
  };
}

/** Waits for the draft's uploads, for at most `limitMs` if given. */
export type WaitForUploads = (limitMs?: number) => Promise<void>;

/**
 * How long a spoken message waits as speech. Its words are not in the composer
 * meanwhile, so past this they are put there, and the message waits as a typed
 * one: on screen, saved, and in order with whatever is said next.
 */
export const SPOKEN_WAIT_LIMIT_MS = 10_000;

/**
 * The composer's {@link SendWait}. Changing `draftOwner` (the conversation, or
 * that another is being opened) takes a waiting send back: the draft is shared by the box's chats, so words typed
 * after a switch would otherwise go to the chat that was left.
 */
export function useSendWait(opts: { draftOwner: string; awaitPendingUploads: () => Promise<void> }): { sendWait: SendWait; waitForUploads: WaitForUploads } {
  const { draftOwner, awaitPendingUploads } = opts;
  const sendWait = useMemo(() => createSendWait(), []);
  useEffect(() => () => { sendWait.get()?.cancel(); }, [sendWait, draftOwner]);
  const waitForUploads = useCallback<WaitForUploads>(
    (limitMs) => sendWait.wait({ uploads: awaitPendingUploads, limitMs }),
    [sendWait, awaitPendingUploads],
  );
  return { sendWait, waitForUploads };
}

const SendWaitContext = createContext<SendWait | null>(null);
export const SendWaitProvider = SendWaitContext.Provider;

const NEVER_WAITING = createSendWait();

/** The send that has been waiting long enough to show, or null. */
export function useShownSendWait(): WaitingSend | null {
  const store = useContext(SendWaitContext) ?? NEVER_WAITING;
  const waiting = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [shown, setShown] = useState<WaitingSend | null>(null);
  useEffect(() => {
    if (waiting === null) return;
    const timer = setTimeout(() => { setShown(waiting); }, SHOW_AFTER_MS);
    return () => { clearTimeout(timer); };
  }, [waiting]);
  return shown === waiting ? shown : null;
}
