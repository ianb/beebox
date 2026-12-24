import { MODEL_ID } from "./model-ids.js";
import { assertNever, invariant } from "./invariant.js";

/** Agent-engine names shared by box config, chat, and procedure model policy. */
export const AGENT_ENGINES = ["claude", "codex", "pi"] as const;
export type AgentEngine = (typeof AGENT_ENGINES)[number];

/** Narrow an untrusted value (config, URL, CLI flag) to an engine name. */
export function isAgentEngine(value: unknown): value is AgentEngine {
  const engines: readonly unknown[] = AGENT_ENGINES;
  return engines.includes(value);
}

/**
 * Portable procedure tiers, followed by the provider-shaped legacy aliases
 * accepted by existing box cards. New procedure cards should use the tiers.
 */
export const PROCEDURE_MODEL_NAMES = [
  "efficient",
  "balanced",
  "strong",
  "strongest",
  "haiku",
  "sonnet",
  "opus",
  "fable",
] as const;
export type ProcedureModelName = (typeof PROCEDURE_MODEL_NAMES)[number];
export type ProcedureModelTier = "efficient" | "balanced" | "strong" | "strongest";

const LEGACY_TIER: Record<ProcedureModelName, ProcedureModelTier> = {
  efficient: "efficient",
  balanced: "balanced",
  strong: "strong",
  strongest: "strongest",
  haiku: "efficient",
  sonnet: "balanced",
  opus: "strong",
  fable: "strongest",
};

/** The provider a concrete model id runs on — OpenRouter ids ride the claude engine. */
export type ModelProvider = "anthropic" | "openai" | "openrouter";

/**
 * Which provider a concrete model id runs on. Prefix rules match
 * `MODEL_ID`'s families; an id with a slash is OpenRouter's `author/slug`
 * shape, which no other family uses. Unknown ids read as the claude engine's
 * default, whose resolver call sites are engine-scoped.
 *
 * `openrouter` has no {@link PROCEDURE_MODELS} table on purpose: an added
 * model has no tier, so the box's own two slots stand in for one
 * (`resolveTierModel` in `core/model-policy.ts`).
 */
export function providerOf(model: string): ModelProvider {
  if (model.includes("/")) return "openrouter";
  if (model.startsWith("gpt-")) return "openai";
  return "anthropic";
}

/**
 * True when a run on this model leaves first-party Anthropic while riding the
 * claude engine — an owner-added OpenRouter model. Those runs carry
 * their own endpoint and key, and the SDK's Claude-priced cost figure is wrong
 * for them.
 */
export function isThirdPartyModel(model: string | null | undefined): model is string {
  if (model === null || model === undefined) return false;
  const provider = providerOf(model);
  return provider === "openrouter";
}

/**
 * Provider-relative policy, not a claim that models on the same row have equal
 * capability. Claude runs first-party Anthropic, codex runs OpenAI.
 */
const PROCEDURE_MODELS: Record<AgentEngine, Record<ProcedureModelTier, string> | null> = {
  claude: {
    efficient: MODEL_ID.haiku,
    balanced: MODEL_ID.sonnet,
    strong: MODEL_ID.opus,
    strongest: MODEL_ID.fable,
  },
  codex: {
    efficient: MODEL_ID.luna,
    balanced: MODEL_ID.terra,
    strong: MODEL_ID.sol,
    strongest: MODEL_ID.astra,
  },
  // None on purpose: any built-in pi default would spend without the owner
  // adding the model (plan:pi-box-engine, Track 2).
  pi: null,
};

/**
 * Whether an engine has a procedure tier table. pi does not: it runs only the
 * box's added OpenRouter models, so its default and small slots stand in for
 * tiers (plan:pi-box-engine, Track 2).
 */
export function hasProcedureTiers(engine: AgentEngine): boolean {
  switch (engine) {
    case "claude":
    case "codex":
      return true;
    case "pi":
      return false;
    default:
      return assertNever(engine);
  }
}

/** Narrow an untrusted string to a portable tier (or legacy alias). */
export function isProcedureModelName(value: string): value is ProcedureModelName {
  const names: readonly string[] = PROCEDURE_MODEL_NAMES;
  return names.includes(value);
}

/** The tier a procedure model name means — a legacy alias reads as its tier. */
export function procedureTier(name: ProcedureModelName): ProcedureModelTier {
  return LEGACY_TIER[name];
}

/** Resolve a portable procedure tier (or legacy alias) for one native engine. */
export function resolveProcedureModel(params: { engine: AgentEngine; model: ProcedureModelName }): string {
  const table = PROCEDURE_MODELS[params.engine];
  invariant(table !== null, `${params.engine} has no procedure tiers; its models come from the box's added OpenRouter list`);
  return table[LEGACY_TIER[params.model]];
}

/**
 * Tier of a concrete model id — the reverse of {@link PROCEDURE_MODELS}, used to
 * translate a box's pinned model for an engine that cannot run it and to rank
 * one model against another (smarter/dumber).
 *
 * The forward table is one-to-one per engine, so the reverse is exact: each
 * id maps to one tier.
 */
const MODEL_TIERS: Record<string, ProcedureModelTier> = {
  [MODEL_ID.haiku]: "efficient",
  [MODEL_ID.sonnet]: "balanced",
  [MODEL_ID.opus]: "strong",
  [MODEL_ID.fable]: "strongest",
  [MODEL_ID.luna]: "efficient",
  [MODEL_ID.terra]: "balanced",
  [MODEL_ID.sol]: "strong",
  [MODEL_ID.astra]: "strongest",
};

/** Capability order over tiers. Only the relative order is meaningful. */
export const TIER_RANK: Record<ProcedureModelTier, number> = {
  efficient: 0,
  balanced: 1,
  strong: 2,
  strongest: 3,
};

/** The tier a concrete model id belongs to, or null if no engine offers it. */
export function modelTier(model: string): ProcedureModelTier | null {
  return MODEL_TIERS[model] ?? null;
}
