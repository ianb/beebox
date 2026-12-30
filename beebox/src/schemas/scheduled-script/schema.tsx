/**
 * Scheduled script card schema - declarative scheduling for commands.
 *
 * Scheduled scripts define what to run and when. They live in
 * _config/schedules/ and are evaluated by `bbx tick` (cron) and
 * `bbx wakeup` (on-wakeup scripts).
 *
 * The filename stem is the identity (e.g., check-email.scheduled-script.card).
 */

import { stringify as stringifyYaml } from "../../lib/yaml-package.js";
import { z } from "zod";
import { cardSchema, type InferCardFields } from "../../exports/cards.js";
import { parseDuration, parseBudget } from "../../scheduled-script-duration.js";
import { DatetimeField, CronField, RruleField, NotifyField, TimezoneField, zonedDatetime, zonedRruleProblem, type ScheduleNotify } from "../../scheduled-script-fields.js";
import { isValidTimeZone } from "../../shared/zoned-time.js";
import { SCHEDULED_SCRIPT_INSTRUCTIONS } from "./instructions.js";

export { parseDuration, parseBudget } from "../../scheduled-script-duration.js";

// --- Schema ---

/** Why a schedule exists: prose, or `{text?, ref?}` to link a related card. */
const ReasonField = z.union([
  z.string(),
  z.object({
    text: z.string().optional(),
    ref: z.string().optional(),
  }),
]);

const CreateAfterSuccessEntry = z.object({
  path: z.string(),
  args: z.record(z.string(), z.string()).optional(),
});

const RequiresField = z.object({
  connectors: z.array(z.string()).optional(),
});

/** The times a `timezone` makes impossible to read. An invalid zone is the field's own issue. */
function zonedTimeProblems({ timezone, at, until, rrule }: { timezone?: string | undefined; at?: string | undefined; until?: string | undefined; rrule?: string | undefined }): { key: string; message: string }[] {
  if (timezone === undefined || !isValidTimeZone(timezone)) return [];
  const problems: { key: string; message: string }[] = [];
  for (const [key, value] of [["at", at], ["until", until]] as const) {
    const read = value === undefined ? null : zonedDatetime(value, timezone);
    if (read !== null && !read.ok) problems.push({ key, message: read.error });
  }
  const ruleProblem = rrule === undefined ? null : zonedRruleProblem(rrule);
  if (ruleProblem !== null) problems.push({ key: "rrule", message: ruleProblem });
  return problems;
}

export const ScheduledScriptSchema = cardSchema("scheduled-script", {
  brief: "A schedule for a command",
  description: "Declarative scheduling for a command — cron/at/rrule plus budgets, locks, and wakeup opportunism",
  category: "authored",
  searchable: false,
  fields: {
    cron: CronField.optional(),
    at: DatetimeField.optional(),
    rrule: RruleField.optional(),
    timezone: TimezoneField.optional(),
    until: DatetimeField.optional(),
    "not-before": z.string().optional(),
    "on-wakeup": z.boolean().optional(),
    once: z.boolean().optional(),
    enabled: z.boolean().optional(),
    budget: z.string().optional(),
    "lock-group": z.string().optional(),
    "during-chat": z.boolean().optional(),
    timeout: z.string().optional(),
    description: z.string().optional(),
    runs: z.string().optional(),
    notify: NotifyField.optional(),
    "requested-by": z.literal("boxholder").optional(),
    reason: ReasonField.optional(),
    "create-after-success": z.array(CreateAfterSuccessEntry).optional(),
    requires: RequiresField.optional(),
  },
  instructions: SCHEDULED_SCRIPT_INSTRUCTIONS,
  // `enabled` is per-box state, not part of the shipped definition: a box turns
  // a schedule on or off for itself. Declaring it box-owned means a box that
  // only toggled `enabled` still receives upstream definition updates (new
  // cron/runs/description), with its own enabled state carried onto them,
  // instead of the whole card parking as "edited." Any edit beyond `enabled`
  // (retimed cron, changed runs) still parks for review.
  templateMerge: { boxOwnedFields: ["enabled"] },
  superRefine: (fields, ctx) => {
    for (const { key, message } of zonedTimeProblems(fields)) ctx.addIssue({ code: "custom", path: [key], message });
    if ((fields.runs === undefined) === (fields.notify === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [fields.runs === undefined ? "runs" : "notify"],
        message: "a scheduled script needs exactly one of runs (a command) and notify (a notification)",
      });
    }
    const runsProcedure = typeof fields.runs === "string" && /\bprocedure\s+run\b/.test(fields.runs);
    if (fields["during-chat"] === true && (fields.notify !== undefined || runsProcedure)) {
      ctx.addIssue({
        code: "custom",
        path: ["during-chat"],
        message: fields.notify === undefined
          ? "a procedure's agent edits files a chat may be editing, so it waits for the chat; remove during-chat"
          : "a notify: card already runs during a chat; remove during-chat",
      });
    }
    const present: Array<"cron" | "at" | "rrule"> = [];
    if (fields.cron !== undefined) present.push("cron");
    if (fields.at !== undefined) present.push("at");
    if (fields.rrule !== undefined) present.push("rrule");
    if (present.length > 1) {
      for (const key of present) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "cron, at, and rrule are mutually exclusive — specify at most one",
        });
      }
    }
  },
});

// --- Field types (raw frontmatter shape) ---

export type ScheduledScriptFields = InferCardFields<typeof ScheduledScriptSchema>;

// --- Parsed scheduled script (computed/normalized) ---

/** What a schedule does when it fires: run a command, or send a notification. */
export type ScheduleAction =
  | { kind: "runs"; command: string }
  | { kind: "notify"; notify: ScheduleNotify };

export interface ScheduleRequirements {
  connectors: string[];
}

export interface ParsedScheduledScript {
  cron: string | undefined;
  at: string | undefined;
  rrule: string | undefined;
  /** The zone `cron` and `rrule` are read in; without it, the server's clock and UTC. `at` and `until` are already instants. */
  timezone?: string | undefined;
  until: string | undefined;
  notBefore: string | undefined;
  onWakeup: boolean;
  once: boolean;
  enabled: boolean;
  action: ScheduleAction;
  /** `boxholder` when the boxholder asked for this schedule. */
  requestedBy: "boxholder" | undefined;
  description: string | undefined;
  reason: { ref?: string; text?: string } | undefined;
  createAfterSuccess: Array<{ path: string; args: Record<string, string> }>;
  budget: { limitMs: number; windowMs: number } | undefined;
  lockGroup: string | undefined;
  /** The author says the command is safe beside a replying chat. */
  duringChat?: boolean | undefined;
  timeoutMs: number | undefined;
  requires: ScheduleRequirements | undefined;
}

function normalizeReason(reason: ScheduledScriptFields["reason"]): { ref?: string; text?: string } | undefined {
  if (reason === undefined) return undefined;
  if (typeof reason === "string") return { text: reason };
  const out: { ref?: string; text?: string } = {};
  if (reason.ref !== undefined) out.ref = reason.ref;
  if (reason.text !== undefined) out.text = reason.text;
  return out;
}

class ScheduleActionMissingError extends Error {
  constructor() {
    super("scheduled script has neither runs nor notify; the schema's refinement should have refused it");
    this.name = "ScheduleActionMissingError";
  }
}

function scheduleAction(fields: ScheduledScriptFields): ScheduleAction {
  if (fields.runs !== undefined) return { kind: "runs", command: fields.runs };
  if (fields.notify !== undefined) return { kind: "notify", notify: fields.notify };
  throw new ScheduleActionMissingError();
}

/** One line for lists and logs: the command, or `notify: <title>`. */
export function describeScheduleAction(action: ScheduleAction): string {
  return action.kind === "runs" ? action.command : `notify: ${action.notify.title}`;
}

/** `at` or `until` with its instant fixed: a local time in the card's zone becomes UTC. */
function instantField(value: string | undefined, timezone: string | undefined): string | undefined {
  if (value === undefined || timezone === undefined) return value;
  const read = zonedDatetime(value, timezone);
  // The schema refuses a value with no single instant, so this is a card that skipped it.
  if (!read.ok) throw new UnreadableScheduleTimeError(read.error);
  return read.value.toISOString();
}

class UnreadableScheduleTimeError extends Error {
  constructor(problem: string) {
    super(problem);
    this.name = "UnreadableScheduleTimeError";
  }
}

/**
 * Parse a scheduled-script fields object into a typed structure.
 */
export function parseScheduledScript(fields: ScheduledScriptFields): ParsedScheduledScript {
  return {
    cron: fields.cron,
    at: instantField(fields.at, fields.timezone),
    rrule: fields.rrule,
    timezone: fields.timezone,
    until: instantField(fields.until, fields.timezone),
    notBefore: fields["not-before"],
    onWakeup: fields["on-wakeup"] === true,
    once: fields.once === true,
    enabled: fields.enabled !== false,
    action: scheduleAction(fields),
    requestedBy: fields["requested-by"],
    description: fields.description,
    reason: normalizeReason(fields.reason),
    createAfterSuccess: (fields["create-after-success"] ?? []).map((e) => ({
      path: e.path,
      args: e.args ?? {},
    })),
    budget: fields.budget !== undefined ? parseBudget(fields.budget) : undefined,
    lockGroup: fields["lock-group"],
    duringChat: fields["during-chat"] === true,
    timeoutMs: fields.timeout !== undefined ? parseDuration(fields.timeout) : undefined,
    requires:
      fields.requires?.connectors && fields.requires.connectors.length > 0
        ? { connectors: fields.requires.connectors }
        : undefined,
  };
}

// --- Template ---

export interface ScheduledScriptTemplateOptions {
  cron?: string;
  at?: string;
  rrule?: string;
  timezone?: string;
  until?: string;
  notBefore?: string;
  onWakeup?: boolean;
  once?: boolean;
  enabled?: boolean;
  /** The command to run. A card has exactly one of `runs` and `notify`. */
  runs?: string;
  /** The notification to send in place of a command (a reminder). */
  notify?: ScheduleNotify;
  /** `boxholder` when the boxholder asked for this schedule. */
  requestedBy?: "boxholder";
  description?: string;
  /** Why the schedule exists. */
  reason?: string;
  /** A card the reason links to; with it, `reason` becomes `{text?, ref}`. */
  reasonRef?: string;
  createAfterSuccess?: Array<{ path: string; args: Record<string, string> }>;
  budget?: string;
  lockGroup?: string;
  timeout?: string;
  requires?: string[];
}

class InvalidScheduledScriptTemplateError extends Error {
  constructor(issues: string) {
    super(`createScheduledScriptTemplate produced an invalid card: ${issues}`);
    this.name = "InvalidScheduledScriptTemplateError";
  }
}

/**
 * Create a scheduled-script card template (YAML frontmatter + empty body).
 * Throws {@link InvalidScheduledScriptTemplateError} if the assembled fields
 * would fail schema validation — a programmatic caller should fail here, not
 * hand the box a card that can't load.
 */
export function createScheduledScriptTemplate(options: ScheduledScriptTemplateOptions): string {
  const fields: Record<string, unknown> = {};
  if (options.cron !== undefined) fields["cron"] = options.cron;
  if (options.at !== undefined) fields["at"] = options.at;
  if (options.rrule !== undefined) fields["rrule"] = options.rrule;
  if (options.timezone !== undefined) fields["timezone"] = options.timezone;
  if (options.until !== undefined) fields["until"] = options.until;
  if (options.notBefore !== undefined) fields["not-before"] = options.notBefore;
  if (options.onWakeup === true) fields["on-wakeup"] = true;
  if (options.once === true) fields["once"] = true;
  if (options.requestedBy !== undefined) fields["requested-by"] = options.requestedBy;
  if (options.enabled === false) fields["enabled"] = false;
  if (options.budget !== undefined) fields["budget"] = options.budget;
  if (options.lockGroup !== undefined) fields["lock-group"] = options.lockGroup;
  if (options.timeout !== undefined) fields["timeout"] = options.timeout;
  if (options.description !== undefined) fields["description"] = options.description;
  if (options.runs !== undefined) fields["runs"] = options.runs;
  if (options.reasonRef !== undefined) {
    fields["reason"] = {
      ...(options.reason !== undefined && { text: options.reason }),
      ref: options.reasonRef,
    };
  } else if (options.reason !== undefined) {
    fields["reason"] = options.reason;
  }
  if (options.notify !== undefined) fields["notify"] = options.notify;
  if (options.createAfterSuccess !== undefined && options.createAfterSuccess.length > 0) {
    fields["create-after-success"] = options.createAfterSuccess.map((e) => ({
      path: e.path,
      ...(Object.keys(e.args).length > 0 && { args: e.args }),
    }));
  }
  if (options.requires !== undefined && options.requires.length > 0) {
    fields["requires"] = { connectors: options.requires };
  }
  const check = ScheduledScriptSchema.frontmatterSchema.safeParse({
    type: "scheduled-script",
    ...fields,
  });
  if (!check.success) {
    const issues = check.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new InvalidScheduledScriptTemplateError(issues);
  }
  return `---\n${stringifyYaml(fields)}---\n`;
}
