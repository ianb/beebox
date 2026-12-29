/**
 * Connector quiet/failing episodes, run by the scheduler daemon after each
 * box's tick (`box-alerts.ts`).
 *
 * The episode lives in the connector activity record (`connectors/activity.ts`):
 * it is stored when a verdict turns quiet or failing, stamped `notifiedAt` once
 * this pass has recorded it, and dropped when the condition clears, so a
 * relapse is a new episode. The dashboard shows the condition as a
 * `connector-activity:<name>` health check until it clears or the boxholder
 * dismisses it there.
 *
 * A new `failing` episode also sends one `quiet` notification: a connector
 * whose every sync fails has stopped bringing in what the boxholder connected
 * it for, which is the promotion rule's test ("health stays in the app unless
 * it blocks something asked for", plan:notifications,
 * Track E; boxholder decision 2026-10-22, plan:connector-failing-reaches-people).
 * A `quiet` episode is a statistical guess and stays on the dashboard. A
 * boxholder-requested schedule that needs the connector is promoted
 * separately (`promotion.ts`).
 */

import { boxLocalDay } from "../../box/local-day.js";
import { updateConnectorActivity } from "../../../connector-activity/core.js";
import { boxSlug } from "../../../lib/box-slug.js";
import { dayWords } from "../../../shared/source-wording.js";
import { evaluateConnectors, failingWords, withEpisodes, type ConnectorEpisodeState, type FailingVerdict } from "../../../connector-activity/verdict.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { notifyBoxholder, type NotifyServices } from "../../notify-boxholder.js";
import { GOOGLE_TARGET, RECONNECT_GOOGLE, googleReconnectApplies } from "../promotion.js";

interface ConnectorEpisodeResult {
  /** Connectors whose episode began since the last pass. */
  connectors: string[];
}

/** A newly failing connector, as the notice names it. */
interface FailingConnector {
  connector: string;
  verdict: FailingVerdict;
}

/** How a person knows each connector; others go by their connector name. */
const DISPLAY_NAMES: Record<string, string> = {
  gmail: "Gmail",
  "google-calendar": "Google Calendar",
  "google-drive": "Google Drive",
};

function isNew(state: ConnectorEpisodeState): boolean {
  return state.episode !== null && state.episode.notifiedAt === null && state.episode.dismissedAt === null;
}

function displayName(connector: string): string {
  return DISPLAY_NAMES[connector] ?? connector;
}

function joinNames(names: readonly string[]): string {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

/** Whether the recorded error is about a service's request rate. Not a bare 429, which a file name can hold. */
function isRateLimitError(error: string): boolean {
  return /status code 429|too many requests|rate limit/i.test(error);
}

/** The notice's sentences about one connector. */
function failingLine({ connector, verdict }: FailingConnector): string {
  const name = displayName(connector);
  return [
    `${name} ${failingWords(verdict)} since ${dayWords(verdict.since)}.`,
    verdict.someUpdated
      ? "Some items did update in that time, but others may be out of date."
      : "New items may not be arriving.",
    ...(isRateLimitError(verdict.lastError) ? ["The last error is about a limit on how many requests the service accepts."] : []),
  ].join(" ");
}

/** "Gmail has stopped syncing on kitchen", or the weaker claim when some syncs still did something. */
function noticeTitle(failing: FailingConnector[], box: string): string {
  const names = joinNames(failing.map(({ connector }) => displayName(connector)));
  const one = failing.length === 1;
  const stopped = failing.every(({ verdict }) => verdict.everySync && !verdict.someUpdated);
  if (stopped) return `${names} ${one ? "has" : "have"} stopped syncing on ${box}`;
  return `${names} ${one ? "is" : "are"} having trouble syncing on ${box}`;
}

/**
 * Tell the boxholder, once, that these connectors keep failing. One
 * attempt: the episodes are already stamped, so a send that throws is logged
 * and never retried, and the dashboard warning still stands.
 */
async function notifyFailingConnectors(
  boxRoot: string,
  { failing, now, services }: { failing: FailingConnector[]; now: Date; services?: NotifyServices | undefined },
): Promise<void> {
  const names = failing.map(({ connector }) => displayName(connector));
  const reconnect = await googleReconnectApplies(boxRoot, failing.map(({ connector }) => connector));
  const body = [
    ...failing.map(failingLine),
    "The error is on the dashboard.",
    ...(reconnect ? [RECONNECT_GOOGLE] : []),
  ].join("\n");
  try {
    await notifyBoxholder(boxRoot, {
      intent: {
        title: noticeTitle(failing, await boxSlug(boxRoot)),
        body,
        target: reconnect ? GOOGLE_TARGET : { kind: "dashboard" },
        loudness: "quiet",
        source: "connector-activity",
      },
      now,
      services,
    });
  } catch (e) {
    console.error(`[connector-activity] could not tell the boxholder that ${names.join(", ")} keep failing: ${errorMessage(e)}`);
  }
}

/**
 * Bring every connector's episode up to date, stamp the new ones, and send one
 * notice for those that are failing. Returns null when no episode is new.
 */
export async function updateConnectorEpisodes(
  boxRoot: string,
  { now, services }: { now: Date; services?: NotifyServices | undefined },
): Promise<ConnectorEpisodeResult | null> {
  const today = await boxLocalDay(boxRoot, now);
  let fresh: ConnectorEpisodeState[] = [];
  await updateConnectorActivity(boxRoot, (file) => {
    const states = evaluateConnectors(file, today);
    fresh = states.filter(isNew);
    const stamped = states.map((state) =>
      isNew(state) && state.episode !== null ? { ...state, episode: { ...state.episode, notifiedAt: now.toISOString() } } : state,
    );
    return withEpisodes(file, stamped);
  });
  const failing = fresh.flatMap(({ connector, verdict }) => verdict.kind === "failing" ? [{ connector, verdict }] : []);
  if (failing.length > 0) await notifyFailingConnectors(boxRoot, { failing, now, services });
  return fresh.length === 0 ? null : { connectors: fresh.map(({ connector }) => connector) };
}
