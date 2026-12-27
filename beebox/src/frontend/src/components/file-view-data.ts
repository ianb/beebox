/**
 * Loading the bytes a `FileView` renders: card frontmatter/body via tRPC, raw
 * text via `/api/files/*`, and the live-reload subscription that keeps both
 * current. Split out of `FileView.tsx` so the shell there is only the chrome
 * and the renderer choice.
 *
 * The rule this module exists to hold: a failed *refresh* never takes content
 * away. See `lib/file-load-state.ts` for the decision itself.
 */

import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { trpc } from "../lib/trpc/client";
import { ATTACH_SUFFIX } from "@shared/attach-path";
import { apiRawFileUrl, getApiBase } from "../api";
import { useLiveRefresh } from "../hooks/useLiveRefresh";
import { isBinaryPath, pathExt } from "../lib/binary-files";
import { RequestError } from "../lib/errors";
import { resolveLoadState, type LoadFailure } from "../lib/file-load-state";
import { boxRecovery, untilBoxAnswers } from "../lib/trpc/box-recovery";
import { fetchFromBox } from "../lib/trpc/transient";
import { anyFileChange, fileChangeAt } from "../lib/live-refresh";
import { isInTrash } from "@shared/trash-path";
import type { FileData } from "../file-type-registry";
import { cardLoadRecovery, type CardLoadRecovery } from "../lib/moved-card-recovery";
import { noteRequestStart } from "../lib/runtime-lint/fetch-storm";
import { useRefreshEpisode } from "../lib/runtime-lint/refresh-episode";

/* ---------- path classification ---------- */

export function isCardPath(path: string): boolean {
  return path.endsWith(".card");
}

export function isMarkdownPath(path: string): boolean {
  return path.endsWith(".md");
}

/**
 * A text file the plaintext renderer shows: not a directory, card, JSON, or
 * binary file. FileView puts these on the card surface, as it does `.md`.
 */
export function isPlaintextPath(path: string): boolean {
  return !isDirectoryPath(path) && !isCardPath(path) && !isJsonPath(path) && !isBinaryPath(path);
}

function isDirectoryPath(path: string): boolean {
  // An extension is a good proxy for "this is a file" except for the one
  // directory convention that carries a suffix: every card's attachments live in
  // a sibling `<basename>.attach/`. Classifying those as files sent the shell to
  // fetch a directory's body as text, so every attachment directory in every box
  // rendered "Failed to load: 404" on the card page while listing fine in Browse.
  // Only a path ENDING in the suffix is the directory itself; `foo.attach/photo.jpg`
  // is a file inside it and is classified by its own extension below.
  if (path.endsWith(ATTACH_SUFFIX)) return true;
  return pathExt(path) === "";
}

/**
 * JSON is fetched by its own renderer (renderers/json.tsx), which gates on
 * file size before pulling a potentially-huge body — so, like binary files,
 * the shell must not prefetch it as text.
 */
function isJsonPath(path: string): boolean {
  return pathExt(path) === ".json";
}

/**
 * Whether a failure means "this card does not exist" rather than "the load
 * failed". The view answers the first with `MissingCardState` — an offer to
 * create it — and only the second with an error.
 */
export function isMissingCardFailure(path: string, failure: LoadFailure): boolean {
  return isCardPath(path) && failure.detail.startsWith("Card not found:");
}

/* ---------- data loading ---------- */

/** The box answered that a text file is not there: it may have moved. */
class FileNotFoundError extends RequestError {
  constructor(message: string) {
    super(message);
    this.name = "FileNotFoundError";
  }
}

export interface LoadResult {
  data: FileData | null;
  loading: boolean;
  /** Set only when there is nothing to show — a first load that failed. */
  error: LoadFailure | null;
  /** Set when `data` is a previous load and the newest refresh failed. */
  stale: LoadFailure | null;
  recovery: CardLoadRecovery | null;
  /** Refetch now: what the stale marker's Refresh action calls. */
  refresh: () => void;
}

export function useFileData(path: string, options?: { recoverMoved?: boolean }): LoadResult {
  const recoverMoved = options?.recoverMoved === true;
  const isCard = isCardPath(path);
  const isDir = isDirectoryPath(path);
  const isBinary = isBinaryPath(path);
  const isJson = isJsonPath(path);
  // JSON, like binary files, is loaded by its own renderer, so the shell
  // passes the path through without prefetching the body.
  const fetchText = !isCard && !isDir && !isBinary && !isJson;
  const apiBase = getApiBase();

  // Card data via tRPC. A restarting box is retried by the tRPC link itself
  // (`lib/trpc/transient.ts`), so this query needs no retry of its own.
  const cardInput = recoverMoved ? { path, recoverMoved: true } : { path };
  const cardQuery = trpc.card.get.useQuery(cardInput, { enabled: isCard });

  // Text content via /api/files/* (managed by React Query). This fetch is not
  // tRPC, so the link's retry does not reach it; `untilBoxAnswers` gives it the
  // same one, and React Query's own retry stays off so the two do not multiply.
  const textQuery = useQuery({
    queryKey: ["file-text", path],
    enabled: fetchText,
    queryFn: async ({ signal }) => {
      noteRequestStart("raw-file", path);
      // The body is read inside the retry: the box can stop partway through it.
      return untilBoxAnswers(async () => {
        const resp = await fetchFromBox(apiRawFileUrl(apiBase, path), { signal });
        if (!resp.ok) {
          const message = `Failed to load: ${resp.status} ${resp.statusText}`;
          throw resp.status === 404 ? new FileNotFoundError(message) : new RequestError(message);
        }
        return resp.text();
      }, { signal, recovery: boxRecovery });
    },
    retry: false,
  });
  // `card.get` says where a moved card went; for a text file, ask on a 404. Not
  // while a new read runs: the file may be back at this path.
  const textMissing = fetchText && !textQuery.isFetching && textQuery.error instanceof FileNotFoundError;
  const movedQuery = trpc.files.movedTo.useQuery({ path }, { enabled: recoverMoved && textMissing, staleTime: 0 });
  // Only this 404's own answer: a cached one may name a place the file has left since.
  const textMovedTo = textMissing && movedQuery.isSuccess && !movedQuery.isFetching ? movedQuery.data?.path : undefined;

  // Live reload via the box event stream: resync this file's data on a matching
  // `file-change` and on a reconnect (`useLiveRefresh`).
  const utils = trpc.useUtils();
  const resync = useCallback(() => {
    // Fire-and-forget: both are react-query refresh triggers whose failure
    // surfaces through the query's own error/isError state, not here.
    if (isCard) {
      void utils.card.get.invalidate({ path });
    } else if (fetchText) {
      void textQuery.refetch();
      void utils.files.movedTo.invalidate({ path });
    }
  }, [path, isCard, fetchText, utils, textQuery]);
  // An errored query is not stale by react-query's reckoning, so `invalidate`
  // alone would not re-run it — the Refresh action asks the query itself.
  const refresh = useCallback(() => {
    if (isCard) {
      void cardQuery.refetch();
    } else if (fetchText) {
      void textQuery.refetch();
      void utils.files.movedTo.invalidate({ path });
    }
  }, [isCard, fetchText, cardQuery, textQuery, utils, path]);
  // Per mounted FileView (one per path): a chat with many embedded files that
  // all reconnect at once coalesces, and a backgrounded tab does not fetch.
  // `fileChangeAt` compares box-relative, so a stray leading slash on this
  // view's path cannot drop the event (the original refresh bug).
  // The box does not watch the trash (`core/box/file-watcher.ts`), so a file
  // open from there re-reads on any change: a move out shows only as a change
  // at the place it went.
  const unwatched = isInTrash(path);
  useLiveRefresh({ when: unwatched ? anyFileChange : fileChangeAt(path), refresh: resync, ...(unwatched ? { burstMs: 1000 } : {}) });

  const cardState = resolveLoadState(cardQuery);
  const textState = resolveLoadState(textQuery);
  // As for a text file: while a new read runs, the card may be back at this path.
  const cardRecovery = cardLoadRecovery(cardQuery.isFetching ? null : cardQuery.error);
  const recovery = useMemo<CardLoadRecovery | null>(
    () => textMovedTo === undefined ? cardRecovery : { kind: "moved", path: textMovedTo },
    [textMovedTo, cardRecovery],
  );

  const result = useMemo<LoadResult>(() => {
    if (isCard) {
      const card = cardState.value;
      if (card === null) {
        return { data: null, loading: cardState.loading, error: cardState.error, stale: null, recovery, refresh };
      }
      return {
        data: {
          path: card.path,
          kind: card.kind,
          type: card.type,
          frontmatter: card.frontmatter,
          body: card.body,
          bodyLineOffset: card.bodyLineOffset,
          schema: card.schema,
          ...(card.detail === undefined ? {} : { detail: card.detail }),
        },
        loading: false,
        error: null,
        stale: cardState.stale,
        recovery,
        refresh,
      };
    }
    if (isDir || isBinary || isJson) {
      return { data: { path }, loading: false, error: null, stale: null, recovery: null, refresh };
    }
    // fetchText. A query with neither value nor failure has not answered yet —
    // the enabled-but-unstarted state the previous code also read as loading.
    if (textState.value === null) {
      const loading = textState.error === null;
      return { data: null, loading, error: textState.error, stale: null, recovery, refresh };
    }
    return { data: { path, content: textState.value }, loading: false, error: null, stale: textState.stale, recovery, refresh };
  }, [isCard, isDir, isBinary, isJson, path, cardState, textState, recovery, refresh]);
  useRefreshEpisode({ path, surface: isCard ? "card-body" : "file", failing: result.stale !== null, error: isCard ? cardQuery.error : textQuery.error });
  return result;
}
