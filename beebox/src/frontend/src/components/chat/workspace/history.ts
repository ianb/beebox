import { isRecord } from "@shared/is-record";
import { conversationSelectionSchema, type ConversationTarget } from "@shared/chat-composer-binding";
import { serializeViewUrl } from "../../../lib/view-url.js";
import type { ViewTarget } from "../../../lib/view-url.js";
import { oppositePane, paneForPath, projectWorkspace } from "./state-model.js";
import { reduceWorkspace } from "./state-reducer.js";
import type { Viewport, WorkspaceAction, WorkspaceState } from "./state-types.js";
import { parseWorkspaceState } from "./storage.js";

export interface ChildReturn {
  path: string;
  index: number;
}

export interface WorkspaceHistoryEntry {
  scope: string;
  identity: string;
  snapshot: string;
  revision: number;
  returnRevision?: number;
  returnIndex?: number;
  /** The child this entry opened, and the entry before it, when closing that child may go back to it (`WorkspaceProvider/child-actions.ts`). */
  childReturn?: ChildReturn;
  viewport?: "desktop" | "mobile";
}

export type ScopedWorkspaceHistory =
  | { kind: "snapshot"; entry: WorkspaceHistoryEntry; state: WorkspaceState }
  | { kind: "none" };

export type WorkspaceNavigationDecision =
  | { kind: "restore-snapshot"; entry: WorkspaceHistoryEntry; state: WorkspaceState }
  | { kind: "open-url"; card: string }
  | { kind: "keep-current" };

export interface WorkspaceAdoption {
  from: string;
  to: string;
}

export function explicitConversationHistoryState<T extends object>(state: T): T & {
  bbxConversation: undefined;
  bbxWorkspaceRevealConversation: true;
} {
  return { ...state, bbxConversation: undefined, bbxWorkspaceRevealConversation: true };
}

/** Existing workspace actions needed to reveal chat while retaining a card. */
export function revealConversationActions({ state, cardPath, viewport }: {
  state: WorkspaceState;
  cardPath: string;
  viewport: Viewport;
}): WorkspaceAction[] {
  if (viewport === "mobile") {
    return [{ type: "showChat", pane: paneForPath(state, cardPath) ?? state.lastCardPane, viewport }];
  }
  const actions: WorkspaceAction[] = [];
  let next = state;
  if (next.layout.kind === "focus") {
    const action: WorkspaceAction = { type: "backToSplit", pane: next.layout.pane };
    actions.push(action);
    next = reduceWorkspace(next, action).state;
  }
  if (projectWorkspace(next, "desktop").transcript === null) {
    const owner = paneForPath(next, cardPath) ?? next.lastCardPane;
    actions.push({ type: "showChat", pane: oppositePane(owner), viewport });
  }
  return actions;
}

/** Convert one pre-workspace overlay entry without fabricating Back provenance. */
export function legacyOverlayActions({ state, incoming, viewport, at }: {
  state: WorkspaceState;
  incoming: ViewTarget | null;
  viewport: Viewport;
  at: number;
}): WorkspaceAction[] {
  const actions: WorkspaceAction[] = [];
  let next = state;
  if (incoming !== null) {
    const open: WorkspaceAction = { type: "openCard", target: incoming, label: incoming.path, at, viewport };
    actions.push(open);
    next = reduceWorkspace(next, open).state;
  }
  const cardPath = incoming?.path ?? projectWorkspace(next, viewport).foregroundPath;
  if (cardPath !== null) actions.push(...revealConversationActions({ state: next, cardPath, viewport }));
  return actions;
}

/** Keep an explicitly retained card in the URL while mobile shows only chat. */
export function workspaceHistoryTarget({ state, viewport, retainedTarget }: {
  state: WorkspaceState;
  viewport: Viewport;
  retainedTarget?: ViewTarget;
}): ViewTarget | null {
  const foreground = projectWorkspace(state, viewport).foregroundPath;
  return (foreground === null ? undefined : state.tabs[foreground]?.target) ?? retainedTarget ?? null;
}

/** Keep content visible only for the exact identity handoff being adopted. */
export function workspaceDisplayReady(input: {
  renderedIdentity: string;
  storedIdentity: string;
  adoption: WorkspaceAdoption | null;
}): boolean {
  if (input.renderedIdentity === "" || input.storedIdentity === "") return false;
  if (input.renderedIdentity === input.storedIdentity) return true;
  if (input.adoption === null) return false;
  return (input.adoption.from === input.renderedIdentity && input.adoption.to === input.storedIdentity)
    || (input.adoption.to === input.renderedIdentity && input.adoption.from === input.storedIdentity);
}

/**
 * The workspace's identity while the selected conversation could not be
 * resolved (a missing transcript, an unreachable box). Cards are not a
 * conversation's property, so the route's `card=` still opens under it; the
 * chat area says why there is no conversation.
 */
const UNRESOLVED_WORKSPACE_IDENTITY = "unresolved-conversation";

/**
 * Which saved arrangement the workspace shows. An unresolved selection takes
 * the stand-in even when an earlier conversation is still rendered: the route
 * owner publishes only ready selections, so that conversation's identity would
 * never be bound to this route. Its arrangement stays saved for its return.
 */
export function workspaceIdentity(input: { target: ConversationTarget | undefined; unresolved: boolean }): string {
  const { target } = input;
  if (input.unresolved) return UNRESOLVED_WORKSPACE_IDENTITY;
  if (target === undefined) return "";
  return target.kind === "session" ? target.sessionId : target.clientConversationId;
}

/**
 * The workspace may act only after the route owner publishes this identity.
 * The route owner publishes only a ready conversation, so the stand-in is
 * bound by itself.
 */
export function workspaceRouteBound(selection: unknown, identity: string): boolean {
  if (identity === "") return false;
  if (identity === UNRESOLVED_WORKSPACE_IDENTITY) return true;
  const parsed = conversationSelectionSchema.safeParse(selection);
  if (!parsed.success || parsed.data.kind !== "ready") return false;
  const target = parsed.data.target;
  const routeIdentity = target.kind === "session" ? target.sessionId : target.clientConversationId;
  return routeIdentity === identity;
}

function visibleWorkspaceFingerprint(state: WorkspaceState, viewport: Viewport): string {
  const projection = projectWorkspace(state, viewport);
  const target = projection.foregroundPath === null ? null : state.tabs[projection.foregroundPath]?.target;
  return JSON.stringify({
    layout: state.layout,
    displays: { left: state.panes.left.display, right: state.panes.right.display },
    mobileView: viewport === "mobile" ? state.mobileView : null,
    visiblePaths: projection.visiblePaths,
    transcript: projection.transcript,
    target: target === null || target === undefined ? null : serializeViewUrl(target),
  });
}

/** Whether two arrangements show the same thing. An open that changes nothing in view replaces its history entry. */
export function sameWorkspaceView(input: {
  before: WorkspaceState;
  after: WorkspaceState;
  viewport: Viewport;
}): boolean {
  return visibleWorkspaceFingerprint(input.before, input.viewport) === visibleWorkspaceFingerprint(input.after, input.viewport);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Parse only snapshots owned by the active worktree scope and conversation. */
export function parseScopedWorkspaceHistory(
  value: unknown,
  owner: { scope: string; identity: string },
): ScopedWorkspaceHistory {
  if (!isRecord(value)) return { kind: "none" };
  const { scope, identity, snapshot, revision, returnRevision, returnIndex } = value;
  if (scope !== owner.scope || identity !== owner.identity || typeof snapshot !== "string" || !isRevision(revision)) {
    return { kind: "none" };
  }
  const hasReturnRevision = returnRevision !== undefined;
  const hasReturnIndex = returnIndex !== undefined;
  if (hasReturnRevision !== hasReturnIndex) return { kind: "none" };
  if (hasReturnRevision && (!isRevision(returnRevision) || !isRevision(returnIndex))) return { kind: "none" };
  const parsed = parseWorkspaceState(snapshot);
  if (parsed.source !== "v2") return { kind: "none" };
  const entry: WorkspaceHistoryEntry = hasReturnRevision && isRevision(returnRevision) && isRevision(returnIndex)
    ? { scope, identity, snapshot, revision, returnRevision, returnIndex }
    : { scope, identity, snapshot, revision };
  if (value["viewport"] === "desktop" || value["viewport"] === "mobile") entry.viewport = value["viewport"];
  return { kind: "snapshot", entry, state: parsed.state };
}

/** A restored entry wins; otherwise a card URL is a fresh open intent. */
export function decideWorkspaceNavigation(input: {
  history: unknown;
  scope: string;
  identity: string;
  freshCard: string | null;
  /** Canonical card routes are open intents; only /chat projects saved arrangements. */
  cardEntry?: boolean;
}): WorkspaceNavigationDecision {
  if (input.cardEntry && input.freshCard) return { kind: "open-url", card: input.freshCard };
  const parsed = parseScopedWorkspaceHistory(input.history, input);
  if (parsed.kind === "snapshot") return { kind: "restore-snapshot", entry: parsed.entry, state: parsed.state };
  if (input.freshCard !== null && input.freshCard !== "") return { kind: "open-url", card: input.freshCard };
  return { kind: "keep-current" };
}

/**
 * Back is safe only on the show-conversation entry pushed directly after its
 * card entry. A later replace rebuilds the entry without `returnRevision`, and
 * a later push moves the index, so either restores cards in place. The two
 * revisions need not be adjacent: after Back to an older card entry, the
 * revision counter has already moved past it.
 */
export function shouldRestoreMobileWithBack(
  entry: WorkspaceHistoryEntry | undefined,
  currentIndex: number | undefined,
): boolean {
  if (entry?.returnRevision === undefined || entry.returnIndex === undefined) return false;
  if (!isRevision(currentIndex)) return false;
  return entry.returnIndex === currentIndex - 1;
}
