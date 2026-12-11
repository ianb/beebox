/**
 * bbx notify — reach the boxholder from an agent or a script.
 *
 * A thin layer over `notifyBoxholder`: parse the flags, read the body (flag,
 * file, or stdin with `--body -` / `--body-file -`, because a composed body
 * does not belong on a command line), send, and report each channel's
 * delivery. Stdin is read only when a flag asks for it: an agent's shell or a
 * schedule's pipeline can hold an open stdin pipe, and an implicit read would
 * wait on it forever. `--check` reports which
 * channels can reach the person without sending, so an agent can check before
 * promising a reminder. `--dry-run` prints the intent, who each channel would
 * reach, the presence reading, and the channels a send would try, and sends
 * and logs nothing; with no `--target` it previews `chat:new`. See plan:notifications (Track A, "Testability").
 *
 * From a box-spawned shell every mode asks the box server, which holds the
 * channel keys; elsewhere it runs in this process (`notify-route.ts`).
 *
 * Exit codes: 0 when the notification reached the person (a channel sent it,
 * or it was held back because the person is in the app, which shows it); 1
 * when it reached nobody (every tried channel failed, or none could be tried),
 * or `--check` finds no channel; 2 on a bad flag or target. `--dry-run` exits 0
 * on valid flags.
 */

import * as fs from "node:fs/promises";
import { Command } from "commander";
import { requireBoxRoot } from "../../../lib/paths/core.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { notificationReached, notifyBoxholder, type NotificationInput, type NotifyResult, type NotifyServices } from "../../../core/notify-boxholder.js";
import { channelReach, describeRoute, notifyRoute, onServer, type NotifyRoute } from "../../lib/notify-route.js";
import { CHANNELS, LOUDNESS, type ChannelName, type Delivery, type Loudness } from "../../../core/notification/intent.js";
import { formatTarget, InvalidTargetError, parseTarget, type Target } from "../../../core/notification/target.js";
import { printDryRun } from "./dry-run.js";
import { targetProblem } from "../../../core/notification/target-check.js";
import { err, ok, type Result } from "../../../shared/result.js";
import { resolveChatSessionId } from "../../../core/chat/session/id-file.js";
import { MEMORY_ENV } from "../../../core/schedule/memory.js";

export interface NotifyCliOptions {
  body?: string | undefined;
  bodyFile?: string | undefined;
  target?: string | undefined;
  loudness?: string | undefined;
  tag?: string | undefined;
  channel?: string | undefined;
  check?: boolean | undefined;
  targetsFromStdin?: boolean | undefined;
  dryRun?: boolean | undefined;
  presence?: string | undefined;
  verbose?: boolean | undefined;
}

export interface NotifyRun {
  title: string | undefined;
  options: NotifyCliOptions;
  /** Piped stdin, or null when stdin is a terminal. Read only when a flag asks: `-` as the body, or `--targets-from-stdin`. */
  readStdin: (() => Promise<string>) | null;
  /** Which code or chat session wrote it. */
  source: string;
  /** Services for an in-process delivery; a delivery through the box server uses the server's. */
  services?: NotifyServices | undefined;
}

/** A usage error message (exit 2), or the parsed value. */
type Parsed<T> = Result<T>;

function pick<T extends string>(opts: { value: string | undefined; allowed: readonly T[]; flag: string }): Parsed<T | undefined> {
  const { value, allowed, flag } = opts;
  if (value === undefined) return { ok: true, value };
  const found = allowed.find((a) => a === value);
  return found === undefined ? err(`${flag} must be one of ${allowed.join(", ")} (got "${value}")`) : ok(found);
}

function target(value: string): Parsed<Target> {
  try {
    return ok(parseTarget(value.trim()));
  } catch (e) {
    if (e instanceof InvalidTargetError) return err(e.message);
    throw e;
  }
}

/** `--body -` or `--body-file -`: the body is stdin. */
async function bodyFromStdin(run: NotifyRun): Promise<Parsed<string>> {
  if (run.options.targetsFromStdin === true) return err("stdin carries the targets with --targets-from-stdin; give the body with --body or --body-file");
  if (run.readStdin === null) return err("the body is stdin (-), but nothing is piped on stdin");
  return ok((await run.readStdin()).replace(/\r?\n$/, ""));
}

async function readBody(run: NotifyRun): Promise<Parsed<string>> {
  const { options } = run;
  if (options.body !== undefined && options.bodyFile !== undefined) return err("give --body or --body-file, not both");
  if (options.body === "-" || options.bodyFile === "-") return bodyFromStdin(run);
  if (options.body !== undefined) return ok(options.body);
  if (options.bodyFile !== undefined) {
    try {
      return ok((await fs.readFile(options.bodyFile, "utf-8")).replace(/\r?\n$/, ""));
    } catch (e) {
      return err(`could not read --body-file ${options.bodyFile}: ${errorMessage(e)}`);
    }
  }
  return ok("");
}

/** A dry run with no `--target` previews a new chat, where most notifications land. */
const DRY_RUN_TARGET = "chat:new";

async function readTargets(run: NotifyRun): Promise<Parsed<Target[]>> {
  const { options } = run;
  if (options.targetsFromStdin !== true) {
    const given = options.target ?? (options.dryRun === true ? DRY_RUN_TARGET : undefined);
    if (given === undefined) return err("--target is required (or --targets-from-stdin)");
    const one = target(given);
    return one.ok ? ok([one.value]) : one;
  }
  if (options.target !== undefined) return err("give --target or --targets-from-stdin, not both");
  if (run.readStdin === null) return err("--targets-from-stdin needs targets piped on stdin, one per line");
  const lines = (await run.readStdin()).split("\n").filter((line) => line.trim() !== "");
  if (lines.length === 0) return err("--targets-from-stdin read no targets");
  const targets: Target[] = [];
  for (const line of lines) {
    const parsed = target(line);
    if (!parsed.ok) return parsed;
    targets.push(parsed.value);
  }
  return ok(targets);
}

export interface NotifyRequestParsed {
  title: string;
  loudness: Loudness;
  channel: ChannelName | undefined;
  targets: Target[];
  body: string;
  /** `--presence`: the active-web count a dry run assumes in place of the reading. */
  presence: number | undefined;
}

function presenceOverride(options: NotifyCliOptions): Parsed<number | undefined> {
  if (options.presence === undefined) return { ok: true, value: undefined };
  if (options.dryRun !== true) return err("--presence applies only with --dry-run");
  if (!/^\d+$/.test(options.presence)) return err(`--presence must be a whole number of active web sessions (got "${options.presence}")`);
  return ok(Number(options.presence));
}

/** Every flag checked, and every target parsed, before anything is sent. */
async function parseRequest(run: NotifyRun): Promise<Parsed<NotifyRequestParsed>> {
  const { options } = run;
  const title = run.title?.trim() ?? "";
  if (title === "") return err("a title is required");
  const loudness = pick({ value: options.loudness, allowed: LOUDNESS, flag: "--loudness" });
  if (!loudness.ok) return loudness;
  const channel = pick({ value: options.channel, allowed: CHANNELS, flag: "--channel" });
  if (!channel.ok) return channel;
  const presence = presenceOverride(options);
  if (!presence.ok) return presence;
  const targets = await readTargets(run);
  if (!targets.ok) return targets;
  const body = await readBody(run);
  if (!body.ok) return body;
  return ok({
    title,
    loudness: loudness.value ?? "quiet",
    channel: channel.value,
    targets: targets.value,
    body: body.value,
    presence: presence.value,
  });
}

function describe(delivery: Delivery): string {
  return `${delivery.channel} ${delivery.status}${delivery.detail === undefined ? "" : ` (${delivery.detail})`}`;
}

async function check(boxRoot: string, opts: { route: NotifyRoute; services: NotifyServices | undefined }): Promise<number> {
  const can = await channelReach(boxRoot, opts);
  const byChannel: Record<ChannelName, boolean> = { apns: can.apns, "web-push": can.webPush };
  for (const channel of CHANNELS) console.log(`${channel}: ${byChannel[channel] ? "yes" : "no"}`);
  return CHANNELS.some((channel) => byChannel[channel]) ? 0 : 1;
}

async function deliver(boxRoot: string, opts: { route: NotifyRoute; run: NotifyRun; intent: NotificationInput; channel: ChannelName | undefined }): Promise<NotifyResult> {
  const { route, run, intent, channel } = opts;
  if (route.kind === "local") return notifyBoxholder(boxRoot, { intent, services: run.services, channel });
  const { title, body, loudness, source, tag } = intent;
  return onServer(() =>
    route.client.notifications.send.mutate({
      intent: { title, body, target: formatTarget(intent.target), loudness, source, ...(tag === undefined ? {} : { tag }) },
      channel,
    }),
  );
}

async function send(boxRoot: string, opts: { route: NotifyRoute; run: NotifyRun }): Promise<number> {
  const { route, run } = opts;
  const parsed = await parseRequest(run);
  if (!parsed.ok) {
    console.error(`Error: ${parsed.error}`);
    return 2;
  }
  // Every target is checked against the box before any is sent or previewed.
  for (const t of parsed.value.targets) {
    const problem = await targetProblem(boxRoot, t);
    if (problem !== null) {
      console.error(`Error: ${problem}`);
      return 2;
    }
  }
  // TODO(env-migration): a harness flag read lazily, like BBX_NOTIFY_FAKE. A watch being tried sets it for its command.
  if (run.options.dryRun === true || process.env.BBX_NOTIFY_DRY_RUN === "1") {
    const configured =
      route.kind === "server" ? (await onServer(() => route.client.notifications.channels.query())).configured : undefined;
    await printDryRun(boxRoot, { request: parsed.value, tag: run.options.tag, services: run.services, configured });
    return 0;
  }
  const { title, loudness, channel, targets, body } = parsed.value;
  let exitCode = 0;
  for (const t of targets) {
    const result = await deliver(boxRoot, {
      route,
      run,
      intent: { title, body, target: t, loudness, tag: run.options.tag, source: run.source },
      channel,
    });
    const parts = [...result.deliveries.map(describe), ...(result.shown ? ["shown in the open app"] : [])];
    const line = `${result.id}: ${parts.join(", ") || "no channel tried"}`;
    if (notificationReached(result)) {
      console.log(line);
    } else {
      console.error(`Not delivered: ${line}`);
      exitCode = 1;
    }
  }
  return exitCode;
}

/** The command's logic with `boxRoot` given, returning the exit code: the seam `test/cli/commands/notify/command.test.ts` drives. */
export async function runNotify(boxRoot: string, run: NotifyRun): Promise<number> {
  const route = notifyRoute();
  if (run.options.verbose === true) console.error(describeRoute(route));
  return run.options.check === true ? check(boxRoot, { route, services: run.services }) : send(boxRoot, { route, run });
}

/** Who sent it: the chat session running this shell, else the schedule whose pipeline ran it, else the command. */
export function notifySource({ chatSession, env }: { chatSession: string | null; env: NodeJS.ProcessEnv }): string {
  if (chatSession !== null) return `chat:${chatSession}`;
  const schedule = env[MEMORY_ENV.scheduleName];
  return schedule === undefined || schedule === "" ? "bbx notify" : `schedule:${schedule}`;
}

async function readAllStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf-8");
}

export const notifyCommand = new Command("notify")
  .description("Notify the boxholder: log it, show it in an open app, and send it on the channels its loudness calls for")
  .argument("[title]", "One-line title (required unless --check)")
  .option("--body <text>", "Body text, or - to read it from stdin (default: empty; stdin is never read unless asked)")
  .option("--body-file <path>", "Read the body from a file, or - for stdin")
  .option("--target <target>", "Where a tap lands: chat:<sessionId>, chat:new, chat:new:<place directory> (a new chat in that place), place:<place directory> (the place's latest chat), card:<path>, question:<path>, admin:<section>, dashboard (with --dry-run, default chat:new)")
  .option("--loudness <loudness>", "dot (badge only), quiet (no sound; held back while the person is in the app), or loud", "quiet")
  .option("--tag <tag>", "Collapse key: a later notification with the same tag replaces this one")
  .option("--channel <channel>", "Deliver on this channel only (apns, web-push); for testing")
  .option("--check", "Print which channels can reach the person and send nothing; exit 1 when none can")
  .option("--dry-run", "Print the intent, who each channel would reach, the presence reading, and the channels a send would try; send and log nothing")
  .option("--presence <n>", "With --dry-run: assume this many active web sessions in place of the live reading")
  .option("-v, --verbose", "Say on stderr whether delivery went through the box server or ran in this process")
  .option("--targets-from-stdin", "Read one target per line from stdin and send one notification each (body from --body or --body-file)")
  .action(async (title: string | undefined, options: NotifyCliOptions) => {
    try {
      const boxRoot = await requireBoxRoot();
      const chatSession = await resolveChatSessionId({ waitMs: 0 });
      const exitCode = await runNotify(boxRoot, {
        title,
        options,
        readStdin: process.stdin.isTTY === true ? null : readAllStdin,
        source: notifySource({ chatSession, env: process.env }),
      });
      process.exit(exitCode);
    } catch (e) {
      console.error(`Error: ${errorMessage(e)}`);
      process.exit(1);
    }
  });
