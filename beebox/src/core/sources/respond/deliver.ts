/**
 * What the box does when a source starts failing. One response per episode,
 * never one per run. A failure the person can fix (a login) is a notice; a
 * failure an agent might fix (the site changed, or the recipe asked for a
 * review) wakes an agent; a failure
 * that may pass by itself (the site is down) gets nothing for a day. A
 * failure an agent was woken for and that is still open a day later is told to
 * the person: the agent may have died. A source
 * replaces a default with its `responses` field.
 *
 * `dueResponses` is the pure decision; `respond` carries the responses out
 * and stamps each episode whose response was delivered. An episode stays
 * unstamped when its notice reached no channel, so the next run of the
 * episode tries again. See plan:web-data-sources (Track E).
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { BOX_DIRS } from "../../../lib/paths/core.js";
import { errnoCode } from "../../../shared/error-guards.js";
import { createScheduledScriptTemplate } from "../../../schemas/scheduled-script/schema.js";
import type { SourceFields } from "../../../schemas/source/schema.js";
import type { DeclaredSource } from "../declare.js";
import { failureDetail, type RunFailure } from "../result.js";
import type { Episode, StoreMeta } from "../state.js";

export interface Notice {
  title: string;
  body: string;
  /** The collapse key: a later notice with the same tag replaces this one. */
  tag: string;
}

export type ResponseAction =
  | { kind: "notify"; notice: Notice }
  /** Wake an agent to repair the recipe; `fallback` is sent when a repair ran within the last day. */
  | { kind: "repair"; fallback: Notice }
  /** The site says the thing no longer exists: tell the person and mark the source gone. */
  | { kind: "gone"; notice: Notice | null };

export interface DueResponse {
  /** Absent for the source as a whole. */
  target?: string;
  episode: Episode;
  action: ResponseAction;
}

/** How long an outage lasts before the person hears of it. */
const QUIET_OUTAGE_MS = 86_400_000;
/** A repair wake at most this often per source; sooner, the person is told instead. Also how long a woken agent has before the person is told. */
const REPAIR_GAP_MS = 86_400_000;

interface Subject {
  name: string;
  fields: SourceFields;
  target?: string;
}

function label({ name, target }: Subject): string {
  return target === undefined ? name : `${name} (${target})`;
}

function authNotice(subject: Subject, failure: Extract<RunFailure, { kind: "auth-required" }>): Notice {
  const site = subject.fields.session ?? subject.name;
  const tag = `source-session:${site}`;
  switch (failure.reason) {
    case "logged-out":
      return { tag, title: `${site} logged the box out`, body: "Log in again in the box browser to keep getting updates." };
    case "wrong-account": {
      const who = subject.fields.account === undefined ? "the account this source expects" : subject.fields.account;
      return { tag, title: `${site} is logged in as someone else`, body: `Log in as ${who} in the box browser.` };
    }
    case "second-factor":
      return { tag, title: `${site} wants a second sign-in step`, body: "Finish signing in, in the box browser." };
  }
}

function plainNotice(subject: Subject, failure: RunFailure): Notice {
  const what = label(subject);
  const tag = subject.target === undefined ? `source:${subject.name}` : `source:${subject.name}:${subject.target}`;
  const detail = failureDetail(failure);
  switch (failure.kind) {
    case "auth-required":
      return authNotice(subject, failure);
    case "blocked":
      return { tag, title: `${what} is being blocked by the site`, body: `${detail}. It keeps its last records and will keep failing until the site lets it through or you stop it.` };
    case "changed":
      return { tag, title: `${what} stopped working: the site changed`, body: `${detail}. It keeps its last records until the recipe is repaired.` };
    case "gone":
      return { tag, title: `${what}: what it reads no longer exists`, body: `${detail}. Its records are kept.` };
    case "needs-review":
      return { tag, title: `${what} read something it could not trust`, body: `${detail}. It keeps its last records until someone has looked.` };
    case "rate-limited":
    case "unreachable":
      return { tag, title: `${what} cannot be read`, body: `${detail}. It keeps its last records.` };
  }
}

/** The response for one episode, or null when none is due now. */
function actionFor(subject: Subject, { episode, now }: { episode: Episode; now: string }): ResponseAction | null {
  const { failure } = episode;
  const configured = subject.fields.responses?.[failure.kind] ?? "default";
  const notice = plainNotice(subject, failure);
  // The whole source vanishing is final whatever the notice preference: the source stops being scheduled.
  if (failure.kind === "gone" && subject.target === undefined) return { kind: "gone", notice: configured === "none" ? null : notice };
  if (configured === "none") return null;
  if (configured === "notify") return { kind: "notify", notice };
  switch (failure.kind) {
    case "auth-required":
    case "blocked":
      return { kind: "notify", notice };
    // `needs-review`: the recipe asked for an agent. The same wake as a changed site, and the same once-a-day limit.
    // `gone` here is one target's: a company's page vanishing is something to repair (find its new address).
    case "gone":
    case "changed":
    case "needs-review":
      if (episode.repairAt === undefined) return { kind: "repair", fallback: notice };
      return Date.parse(now) - Date.parse(episode.repairAt) > REPAIR_GAP_MS ? { kind: "notify", notice } : null;
    case "rate-limited":
    case "unreachable":
      return Date.parse(now) - Date.parse(episode.since) > QUIET_OUTAGE_MS ? { kind: "notify", notice } : null;
  }
}

/** Every response due now: one per open episode (source and targets) that has not had its response. */
function dueResponses(source: { name: string; fields: SourceFields }, { meta, now }: { meta: StoreMeta; now: string }): DueResponse[] {
  const due: DueResponse[] = [];
  if (meta.episode !== undefined && meta.episode.notifiedAt === undefined) {
    const action = actionFor(source, { episode: meta.episode, now });
    if (action !== null) due.push({ episode: meta.episode, action });
  }
  for (const [target, state] of Object.entries(meta.targets)) {
    if (state.episode === undefined || state.episode.notifiedAt !== undefined || state.unreportedSince !== undefined) continue;
    const action = actionFor({ ...source, target }, { episode: state.episode, now });
    if (action !== null) due.push({ target, episode: state.episode, action });
  }
  return due;
}

/** Send one notice that opens the source card; resolves to whether it reached the person. */
export type SendNotice = (notice: Notice & { cardRel: string }) => Promise<boolean>;

export interface Responded {
  meta: StoreMeta;
  /** Box-relative paths written (a repair schedule card), for one commit. */
  written: string[];
  /** The source is to be marked gone. */
  gone?: { reason: string };
  /** Notices that reached no channel; their episodes stay due. */
  undelivered: string[];
}

/**
 * The one-time schedule card that wakes the repair agent. Each wake has its
 * own name: the scheduler remembers a one-time card's run under its file
 * name, so a reused name would never run again. The `repair-source-` prefix
 * cannot collide with a source's own schedule (`source-<name>`).
 */
function repairScheduleRel(name: string, now: string): string {
  const minute = now.slice(0, 16).replaceAll(/[:-]/g, "");
  return `${BOX_DIRS.schedules}/repair-source-${name}-${minute}.scheduled-script.card`;
}

/** Write the one-time schedule that wakes the repair agent. A card already waiting counts as written. */
async function writeRepairCard(boxRoot: string, { source, now, targets }: { source: DeclaredSource; now: string; targets: readonly string[] }): Promise<string> {
  const rel = repairScheduleRel(source.name, now);
  const about = targets.length < 2 ? targets.map((target) => ` target ${target}`).join("") : ` targets ${targets.map((target) => JSON.stringify(target)).join(", ")}`;
  const directive = `${source.paths.cardRel}${about}`;
  const content = createScheduledScriptTemplate({
    at: now,
    once: true,
    runs: `bbx procedure run source-repair --directive ${JSON.stringify(directive)}`,
    description: `Repairs the recipe of the source ${source.name}`,
    reasonRef: `/${source.paths.cardRel}`,
  });
  await fs.mkdir(path.join(boxRoot, BOX_DIRS.schedules), { recursive: true });
  try {
    await fs.writeFile(path.join(boxRoot, rel), content, { flag: "wx" });
  } catch (e) {
    if (errnoCode(e) !== "EEXIST") throw e;
  }
  return rel;
}

function stamp(meta: StoreMeta, { due, stamps }: { due: DueResponse; stamps: Pick<Episode, "notifiedAt" | "repairAt"> }): StoreMeta {
  const episode = { ...due.episode, ...stamps };
  if (due.target === undefined) return { ...meta, episode };
  return { ...meta, targets: { ...meta.targets, [due.target]: { ...meta.targets[due.target], episode } } };
}

export interface RespondInput {
  source: DeclaredSource;
  meta: StoreMeta;
  now: string;
  send: SendNotice;
  /** True when another source of the same session already told the person about this login. */
  sessionNoticed: boolean;
}

export async function respond(boxRoot: string, { source, meta, now, send, sessionNoticed }: RespondInput): Promise<Responded> {
  const out: Responded = { meta, written: [], undelivered: [] };
  const notify = async (due: DueResponse, notice: Notice): Promise<void> => {
    const already = sessionNoticed && due.episode.failure.kind === "auth-required";
    if (already || (await send({ ...notice, cardRel: source.paths.cardRel }))) out.meta = stamp(out.meta, { due, stamps: { notifiedAt: now } });
    else out.undelivered.push(notice.title);
  };
  const repairs: DueResponse[] = [];
  for (const due of dueResponses(source, { meta, now })) {
    const { action } = due;
    switch (action.kind) {
      case "notify":
        await notify(due, action.notice);
        break;
      case "gone": {
        // Marked gone only once the person has been told (or asked not to be): an undelivered notice is retried by the next run.
        const before = out.undelivered.length;
        if (action.notice === null) out.meta = stamp(out.meta, { due, stamps: { notifiedAt: now } });
        else await notify(due, action.notice);
        if (out.undelivered.length === before) out.gone = { reason: failureDetail(due.episode.failure) };
        break;
      }
      case "repair": {
        // The limit is per run, not per part: one agent gets every part that failed in this run.
        const last = meta.lastRepairAt;
        if (last !== undefined && Date.parse(now) - Date.parse(last) < REPAIR_GAP_MS) {
          await notify(due, action.fallback);
          break;
        }
        repairs.push(due);
        break;
      }
    }
  }
  if (repairs.length > 0) {
    out.written.push(await writeRepairCard(boxRoot, { source, now, targets: repairs.flatMap((due) => due.target ?? []) }));
    for (const due of repairs) out.meta = stamp(out.meta, { due, stamps: { repairAt: now } });
    out.meta = { ...out.meta, lastRepairAt: now };
  }
  return out;
}
