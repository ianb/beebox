/**
 * Per-box configuration loader.
 *
 * Reads _config/box.json from each box root. Caches results.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import { errnoCode } from "../../shared/error-guards.js";
import { isRecord } from "../../shared/is-record.js";
import { getBoxDir } from "../../lib/paths/core.js";
import { pluginNames } from "../../plugins.js";
import {
  AGENT_ENGINES,
  isAgentEngine,
  modelTier,
  type AgentEngine,
} from "../../shared/agent-models.js";
import { normalizeModelId } from "../../shared/model-ids.js";
import { ADDED_MODEL_LABEL_MAX, isOpenRouterModelId, type AddedModel } from "../../shared/chat-models.js";
import type { PresentationConfig } from "../../shared/card-theme/core.js";

export type { AgentEngine } from "../../shared/agent-models.js";

export interface BoxConfig {
  /** Card and chrome presentation choices. Validated separately by the theme host. */
  presentation?: PresentationConfig;
  /**
   * Whether Claude Code may send Anthropic its own usage metrics and error
   * reports on runs that use a Claude model. Missing means on. Runs on a
   * third-party model never send them (`core/provider-env/core.ts`).
   */
  claudeCodeTelemetry?: "on" | "off";
  /**
   * Whether Codex may send OpenAI its usage analytics. Missing means off: the
   * analytics carry hashes of accepted code lines that the docs do not mention
   * (`docs/security-report.md`, telemetry row).
   */
  codexTelemetry?: "on" | "off";
  /**
   * Whether this box's Codex agents get the services connected to the host's
   * ChatGPT account as tools. Missing means off: the account is the person's,
   * and every member of the box would act through it.
   */
  codexConnectedApps?: "on" | "off";
  /** Native agent harness used for new box jobs and chats. Missing means Claude. */
  agentEngine?: AgentEngine;
  /**
   * The box's pinned model — a concrete id from one engine's registry. Chats
   * that made no choice of their own follow it, and the reactor runs on it.
   * Missing means `core/model-policy.ts` chooses: a chat and each kind of job have their own tier.
   */
  agentModel?: string;
  /**
   * The model the box's cheap structured passes use — chat review, retro
   * observation, triage. Missing means the `efficient` tier for whichever
   * engine the invocation runs on.
   */
  smallModel?: string;
  /**
   * Who files routine mail before the intake agent sees it: the small model on
   * the box's own login, or Jev with the box's OpenRouter key. Missing means
   * nobody, so the agent takes all of it (`docs/triage.md`, "Routine mail").
   */
  routineMail?: "small" | "jev";
  /**
   * OpenRouter models the owner added in admin. The only way one becomes
   * selectable: they bill per use, and holding an `openrouter` key enables
   * nothing for chat on its own (`plan:openrouter-chat-models`).
   * Missing means none.
   */
  openrouterModels?: AddedModel[];
  /**
   * Which native harnesses this box may offer at all — a box with no Codex
   * subscription should not be offered Codex chats. Missing means only
   * {@link BoxConfig.agentEngine} is enabled, which is how every box behaved
   * before the field existed.
   */
  engines?: Partial<Record<AgentEngine, boolean>>;
  publicUrl?: string;
  allowedEmails?: string[];
  /** IANA timezone for this box (e.g. "America/Chicago"). Used in all agent prompts. */
  timezone?: string;
  /**
   * Which Google services this box is allowed to use.
   * If missing, no Google services are enabled (safe default).
   * Example: { calendar: true, gmail: false, drive: false }
   */
  googleServices?: Partial<Record<"calendar" | "gmail" | "drive", boolean>>;
  /**
   * Agent browsing acts as the box owner. Set on boxes BUILT for agent-driven
   * testing (test1 and its clones); absent, the browse key clears the wall and
   * is nobody. A box a person actually uses must not set this.
   */
  agentBrowsing?: "owner";
  /**
   * Every notification from this box goes to a fake channel and nothing
   * reaches a phone. Set on journey walk boxes by their `prepare`; read by
   * `notifyFakeMode` (`core/notification/fake-mode.ts`), and box health warns
   * while it is set. A box a person actually uses must not set this.
   */
  fakeNotifications?: true;
  /**
   * The in-repo plugins this box has activated, by registry name
   * (`src/plugins.ts`; `docs/plugins.md`). Missing means none. Read through
   * {@link activePluginNames}, which rejects entries that name no plugin.
   */
  plugins?: string[];
  /**
   * Search areas and kind weights, as hand-written JSON. Read through
   * {@link loadSearchConfig}, which validates it (`box-docs/bbx-commands.md`, "Areas").
   */
  search?: unknown;
}

/** A box-relative path prefix: no leading slash, no `..`, no empty segment. A trailing slash is dropped. */
const searchPrefix = z
  .string()
  .transform((value) => value.replace(/\/+$/, ""))
  .refine(
    (value) => value !== "" && !value.startsWith("/") && value.split("/").every((seg) => seg !== "" && seg !== ".."),
    "must be a box-relative path"
  );

const searchConfigSchema = z
  .object({
    /** Area name to the box-relative prefixes it covers. */
    areas: z.record(z.string().min(1).refine((name) => name !== "all", "`all` means every area in --area"), z.array(searchPrefix).min(1)).default({}),
    /** Card type to a score multiplier. */
    kindWeights: z.record(z.string().min(1), z.number().positive().finite()).default({}),
  })
  .strict();

export interface SearchConfig {
  areas: Record<string, string[]>;
  kindWeights: Record<string, number>;
}

/**
 * The box's `search` settings. Missing means no areas and no weights. A
 * malformed value gives the same empty settings plus a `warning`: a typo in
 * hand-edited JSON must not stop search, and the caller shows the warning.
 */
export async function loadSearchConfig(boxRoot: string): Promise<SearchConfig & { warning: string | null }> {
  const raw = (await loadBoxConfig(boxRoot)).search;
  if (raw === undefined) return { areas: {}, kindWeights: {}, warning: null };
  const parsed = searchConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const problem = parsed.error.issues
      .map((issue) => `${["search", ...issue.path.map(String)].join(".")}: ${issue.message}`)
      .join("; ");
    return {
      areas: {},
      kindWeights: {},
      warning: `_config/box.json search settings ignored, searching everything (${problem})`,
    };
  }
  return { ...parsed.data, warning: null };
}

/** Validated Claude Code telemetry setting for first-party runs. An invalid value reads as off. */
export async function loadClaudeCodeTelemetry(boxRoot: string): Promise<"on" | "off"> {
  const value: unknown = (await loadBoxConfig(boxRoot)).claudeCodeTelemetry;
  if (value === undefined || value === "on") return "on";
  if (value !== "off") console.warn(`[box-config] Treating invalid claudeCodeTelemetry value as off: ${JSON.stringify(value)}`);
  return "off";
}

/** Validated Codex analytics setting. Only an explicit "on" turns it on. */
export async function loadCodexTelemetry(boxRoot: string): Promise<"on" | "off"> {
  const value: unknown = (await loadBoxConfig(boxRoot)).codexTelemetry;
  if (value === "on") return "on";
  if (value !== undefined && value !== "off") console.warn(`[box-config] Treating invalid codexTelemetry value as off: ${JSON.stringify(value)}`);
  return "off";
}

/** Validated Codex connected-services setting. Only an explicit "on" turns them on. */
export async function loadCodexConnectedApps(boxRoot: string): Promise<"on" | "off"> {
  const value: unknown = (await loadBoxConfig(boxRoot)).codexConnectedApps;
  if (value === "on") return "on";
  if (value !== undefined && value !== "off") console.warn(`[box-config] Treating invalid codexConnectedApps value as off: ${JSON.stringify(value)}`);
  return "off";
}

class InvalidAgentEngineError extends Error {
  readonly value: unknown;

  constructor(value: unknown) {
    super(`Box config agentEngine must be one of ${AGENT_ENGINES.join(", ")}`);
    this.name = "InvalidAgentEngineError";
    this.value = value;
  }
}

export type GoogleServiceName = "calendar" | "gmail" | "drive";

export type BoxConfigLoadResult =
  | { status: "absent" }
  | { status: "valid"; config: BoxConfig }
  | { status: "invalid"; error: string };

const cache = new Map<string, { result: BoxConfigLoadResult; mtime: number }>();

/** Config paths already complained about, so a bad file warns once, not per read. */
const warnedConfigPaths = new Set<string>();

function warnOnce(configPath: string, message: string): void {
  if (warnedConfigPaths.has(configPath)) return;
  warnedConfigPaths.add(configPath);
  console.warn(message);
}

/** Explicit invalidation after a same-process config mutation. */
export function clearBoxConfigCache(boxRoot: string): void {
  cache.delete(boxRoot);
}

/**
 * Check if a Google service is allowed for this box.
 * Returns false if googleServices is not configured or the service is not enabled.
 */
export async function isGoogleServiceAllowed(boxRoot: string, service: GoogleServiceName): Promise<boolean> {
  const config = await loadBoxConfig(boxRoot);
  return config.googleServices?.[service] === true;
}

/** True when `Intl.DateTimeFormat` accepts `timeZone` as a valid IANA zone — the only reliable way to validate one (no static zone list ships with Node). */
function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch (_e) {
    return false;
  }
}

/**
 * Load the box timezone (or null if not configured or malformed).
 *
 * A typo'd zone (e.g. `"America/Chciago"`) makes `Intl.DateTimeFormat`
 * throw `RangeError` the moment anything tries to use it — and every
 * plate-state/timezone-aware call site in the todo system (the collector,
 * `bbx query todos`, `collections.query`, the review sweep, session-context's ambient
 * timezone line) does exactly that. Validating HERE, at the one place the
 * raw config value enters the system, means a bad value degrades to the
 * host's own timezone (still wrong, but visibly so — via the warning below
 * — and non-fatal) instead of taking down every one of those call sites
 * with an uncaught `RangeError`. Per the resilient-not-silent boundary rule:
 * loud + degraded, never silent + crashed.
 */
export async function loadBoxTimezone(boxRoot: string): Promise<string | null> {
  const config = await loadBoxConfig(boxRoot);
  const timezone = config.timezone;
  if (timezone === undefined) return null;
  if (!isValidTimeZone(timezone)) {
    console.warn(
      `Box config timezone "${timezone}" is not a valid IANA timezone — falling back to the host timezone.`,
    );
    return null;
  }
  return timezone;
}

/** The box timezone, or the host's when the box sets none (or an invalid one). */
export async function boxTimeZoneOrHost(boxRoot: string): Promise<string> {
  return (await loadBoxTimezone(boxRoot)) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Load the selected native harness. Existing boxes default to Claude. */
export async function loadAgentEngine(boxRoot: string): Promise<AgentEngine> {
  const config = await loadBoxConfig(boxRoot);
  const engine: unknown = config.agentEngine;
  if (engine === undefined) return "claude";
  if (!isAgentEngine(engine)) throw new InvalidAgentEngineError(engine);
  return engine;
}

/** The routine-mail judge the box chose, or null. A value that names none is reported and ignored. */
export async function loadRoutineMail(boxRoot: string): Promise<"small" | "jev" | null> {
  const value: unknown = (await loadBoxConfig(boxRoot)).routineMail;
  if (value === undefined) return null;
  if (value === "small" || value === "jev") return value;
  console.warn(`Box config routineMail ${JSON.stringify(value)} is not "small" or "jev" — ignoring it.`);
  return null;
}

/** Why a `plugins` entry activates nothing; worded by `describeInvalidPluginEntries` (`core/plugins/active.ts`). */
export type PluginConfigProblem =
  | { kind: "unknown-name"; name: string }
  /** The whole field, when it is not an array of strings. */
  | { kind: "malformed"; value: unknown };

/**
 * The active plugins: `plugins` entries that name a registry member, in config
 * order, deduplicated. `invalid` carries one problem per unknown name, or one
 * `malformed` problem (the raw value, nothing active) when the field is not an
 * array of strings. Hand-edited JSON is the boundary here: an unknown name
 * disables that one plugin and nothing else, while a malformed field is one
 * problem, not a list of them.
 */
export async function activePluginNames(boxRoot: string): Promise<{ active: string[]; invalid: PluginConfigProblem[] }> {
  const raw: unknown = (await loadBoxConfig(boxRoot)).plugins;
  if (raw === undefined) return { active: [], invalid: [] };
  if (!Array.isArray(raw) || !raw.every((entry) => typeof entry === "string")) {
    return { active: [], invalid: [{ kind: "malformed", value: raw }] };
  }
  const known = new Set(pluginNames());
  const active: string[] = [];
  const invalid: PluginConfigProblem[] = [];
  for (const name of raw) {
    if (!known.has(name)) invalid.push({ kind: "unknown-name", name });
    else if (!active.includes(name)) active.push(name);
  }
  return { active, invalid };
}

/**
 * Load the box's pinned model, or null when no policy is set.
 *
 * A hand-edited value that no engine offers is rejected here rather than
 * carried to a spawn boundary that would silently drop it: the warning fires
 * once per config load (the loader caches by mtime), and the box reads as one
 * with no pin instead of failing.
 */
export async function loadBoxModel(boxRoot: string): Promise<string | null> {
  return readConfiguredModel(boxRoot, "agentModel");
}

/**
 * Load the box's small-pass model, or null when unset. Null is not "no model"
 * here — the caller falls back to the `efficient` tier — but it is still the
 * honest answer to "did the boxholder choose one".
 */
export async function loadSmallModel(boxRoot: string): Promise<string | null> {
  return readConfiguredModel(boxRoot, "smallModel");
}

/**
 * Read one of the config's model fields, rejecting a value no engine offers.
 *
 * The rejection happens here rather than at a spawn boundary because that is
 * where it would go silent: `isChatModelAllowed` would drop the value and the
 * box would run another model while its config claimed otherwise. The
 * loader caches by mtime, so the warning fires once per config load.
 */
async function readConfiguredModel(
  boxRoot: string,
  field: "agentModel" | "smallModel",
): Promise<string | null> {
  const config = await loadBoxConfig(boxRoot);
  const model = config[field];
  if (model === undefined) return null;
  // An added OpenRouter model may fill either slot. On an OpenRouter-default
  // box the small slot is what efficient and balanced work runs on
  // (boxholder, 2026-10-15; `resolveTierModel`).
  if (typeof model === "string" && (await isConfigurableModel(boxRoot, model))) {
    return normalizeModelId(model);
  }
  if (typeof model !== "string" || modelTier(normalizeModelId(model)) === null) {
    console.warn(
      `Box config ${field} ${JSON.stringify(model)} is not a model any engine offers — ignoring it.`,
    );
    return null;
  }
  return normalizeModelId(model);
}

/**
 * Can this id be the box's default model? Any id with a tier, or an
 * OpenRouter model the owner added. The one rule behind both the config
 * loader and the admin write, so the two cannot disagree about what "Saved"
 * means.
 */
export async function isConfigurableModel(boxRoot: string, model: string): Promise<boolean> {
  if (modelTier(normalizeModelId(model)) !== null) return true;
  return (await loadAddedModels(boxRoot)).some((m) => m.id === model);
}

/**
 * The box's added OpenRouter models, in the owner's order. A malformed entry
 * is dropped with a warning rather than failing the whole list: a hand edit
 * that breaks one row should not take the others away. Duplicate ids keep the
 * first. A chat whose pick was dropped refuses at spawn, naming admin.
 */
export async function loadAddedModels(boxRoot: string): Promise<AddedModel[]> {
  const raw: unknown = (await loadBoxConfig(boxRoot)).openrouterModels;
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    console.warn(`Box config openrouterModels must be a list — ignoring ${JSON.stringify(raw)}.`);
    return [];
  }
  const models: AddedModel[] = [];
  const entries: readonly unknown[] = raw;
  for (const entry of entries) {
    const parsed = parseAddedModel(entry);
    if (parsed === null) {
      console.warn(`Box config openrouterModels entry ${JSON.stringify(entry)} is not {id, label} with an OpenRouter id — ignoring it.`);
    } else if (!models.some((m) => m.id === parsed.id)) {
      models.push(parsed);
    }
  }
  return models;
}

/** One `{id, label}` entry, or null when it is not a valid added model. */
export function parseAddedModel(entry: unknown): AddedModel | null {
  if (!isRecord(entry)) return null;
  const { id, label } = entry;
  if (typeof id !== "string" || !isOpenRouterModelId(id)) return null;
  if (typeof label !== "string") return null;
  const trimmed = label.trim();
  if (trimmed === "" || trimmed.length > ADDED_MODEL_LABEL_MAX) return null;
  return { id, label: trimmed };
}

/**
 * The engines this box may offer, always including its default.
 *
 * Absent config means "just the default engine" rather than "both": a box that
 * has never said anything about Codex should not be offered it. The default
 * engine is always in the result even when the config disables it — a box whose
 * default engine is off cannot run, so that combination is a configuration
 * mistake to report, not a state to honor.
 */
export async function loadEnabledEngines(boxRoot: string): Promise<AgentEngine[]> {
  const config = await loadBoxConfig(boxRoot);
  const fallback = await loadAgentEngine(boxRoot);
  if (config.engines === undefined) return [fallback];
  if (config.engines[fallback] === false) {
    console.warn(
      `Box config disables its own default engine (${fallback}); treating it as enabled, since nothing could run otherwise.`,
    );
  }
  return AGENT_ENGINES.filter((engine) =>
    engine === fallback || config.engines?.[engine] === true);
}

/**
 * Build a one-line timezone context string for agent prompts.
 * Returns empty string if no timezone is configured.
 */
export async function buildTimezoneContext(boxRoot: string): Promise<string> {
  const tz = await loadBoxTimezone(boxRoot);
  if (!tz) return "";
  return `\nTimezone: ${tz}`;
}

/**
 * Load box config from _config/box.json, with simple mtime-based caching.
 */
export async function loadBoxConfig(boxRoot: string): Promise<BoxConfig> {
  const result = await loadBoxConfigResult(boxRoot);
  return result.status === "valid" ? result.config : {};
}

/**
 * Read the shared box config once while preserving absence and read/parse
 * failure for consumers that must make configuration errors visible.
 */
export async function loadBoxConfigResult(boxRoot: string): Promise<BoxConfigLoadResult> {
  const configPath = path.join(getBoxDir(boxRoot, "config"), "box.json");

  let mtime: number;
  try {
    const stat = await fs.promises.stat(configPath);
    mtime = stat.mtimeMs;
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return { status: "absent" };
    const code = errnoCode(e);
    const error = code === undefined
      ? "Could not inspect box config"
      : `Could not inspect box config (${code})`;
    console.warn(`No box config at ${configPath}, using defaults:`, e);
    return { status: "invalid", error };
  }

  const cached = cache.get(boxRoot);
  if (cached && cached.mtime === mtime) {
    return cached.result;
  }

  try {
    const raw = await fs.promises.readFile(configPath, "utf-8");
    // `JSON.parse` is a boundary: valid JSON that is not an object (`null`,
    // `[]`, `"x"`) would otherwise flow out typed as BoxConfig and throw on the
    // first field read. Treat it as no config, and say so once per path.
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      warnOnce(configPath, `Box config at ${configPath} is not a JSON object, using defaults.`);
      const result: BoxConfigLoadResult = {
        status: "invalid",
        error: "Box config must be a JSON object",
      };
      cache.set(boxRoot, { result, mtime });
      return result;
    }
    // eslint-disable-next-line no-restricted-syntax -- parse boundary: the guard above confirmed an object; each field is validated where it is read.
    const config = parsed as BoxConfig;
    const result: BoxConfigLoadResult = { status: "valid", config };
    cache.set(boxRoot, { result, mtime });
    return result;
  } catch (e) {
    const error = e instanceof SyntaxError
      ? `Could not parse box config: ${e.message}`
      : "Could not read box config";
    if (errnoCode(e) !== "ENOENT") {
      console.warn(`Could not read or parse box config at ${configPath}, using defaults:`, e);
    }
    const result: BoxConfigLoadResult = errnoCode(e) === "ENOENT"
      ? { status: "absent" }
      : { status: "invalid", error };
    cache.set(boxRoot, { result, mtime });
    return result;
  }
}
