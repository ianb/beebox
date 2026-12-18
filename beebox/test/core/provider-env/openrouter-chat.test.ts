// # OpenRouter chat models run only when the owner added them
//
// OpenRouter models bill per use, so a box never runs one because a key
// happens to exist. The owner adds each model in admin (`openrouterModels` in
// box config), and every spawn checks both that list and the key
// (`plan:openrouter-chat-models`). These tests are the gate.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { SDKResultSuccess } from "@anthropic-ai/claude-agent-sdk";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chatModelForEngine, chatModelLabel, chatModelOptions, isChatModelAllowed, isOpenRouterModelId } from "../../../src/shared/chat-models.js";
import { isThirdPartyModel, providerOf, resolveProcedureModel } from "../../../src/shared/agent-models.js";
import { resolveEffectiveModel, resolveSmallModelForEngine, resolveTierModel } from "../../../src/core/model-policy.js";
import { loadAddedModels, loadBoxModel, loadSmallModel } from "../../../src/core/box/config.js";
import { providerEnvAdditions } from "../../../src/core/provider-env/core.js";
import { openRouterChatEnv } from "../../../src/core/provider-env/openrouter-chat.js";
import { ProviderSetupError } from "../../../src/core/provider-setup-error.js";
import { grantSecret, setSecret } from "../../../src/core/secrets/lifecycle.js";
import { boxSlug } from "../../../src/lib/box-slug.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";
import { consoleLines } from "../../helpers/console-lines.js";

const kimi = { id: "moonshotai/kimi-k2-0905:exacto", label: "Kimi K2" };

// Ids rotate; name first-party models by engine, tier and provider.
const opus = resolveProcedureModel({ engine: "claude", model: "strong" });
const sonnet = resolveProcedureModel({ engine: "claude", model: "balanced" });
const haiku = resolveProcedureModel({ engine: "claude", model: "efficient" });
const glm = resolveProcedureModel({ engine: "claude", model: "strong", provider: "glm" });
const sol = resolveProcedureModel({ engine: "codex", model: "strong" });
const named = (model: string | null) => ({ [opus]: "claude strong", [sonnet]: "claude balanced", [haiku]: "claude efficient" })[model ?? ""] ?? model;

async function boxWith(config: Record<string, unknown>) {
  process.env.BBX_SECRETS_FILE = join(await mkdtemp(join(tmpdir(), "bbx-secrets-")), "secrets.json");
  const box = await makeTmpBox();
  await mkdir(join(box.root, "_config"), { recursive: true });
  await writeFile(join(box.root, "_config/box.json"), JSON.stringify(config));
  return box;
}

async function grantKey(boxRoot: string) {
  await setSecret({ name: "openrouter", value: "placeholder-openrouter-key" });
  await grantSecret({ slug: await boxSlug(boxRoot), name: "openrouter", access: "server" });
}

async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return "no refusal";
  } catch (e) {
    return e instanceof ProviderSetupError ? `${e.name}: ${e.message}` : `unexpected: ${String(e)}`;
  }
}

// ## The id shape names the provider
//
// OpenRouter ids are `author/slug`, with an optional `:variant`. No first-party,
// Codex, or GLM id contains a slash, so the slash alone is the provider rule.
void test("OpenRouter ids are author/slug, with an optional :variant.", async (t) => {
  t.check(["deepseek/deepseek-v3.2", kimi.id, glm, opus, sol].map(providerOf), [
    "openrouter",
    "openrouter",
    "glm",
    "anthropic",
    "openai",
  ]);

  t.check([isOpenRouterModelId(kimi.id), isOpenRouterModelId("deepseek"), isOpenRouterModelId("Deep/Seek"), isOpenRouterModelId("a/b:c:d")], [
    true,
    false,
    false,
    false,
  ]);
});

// ## The static menu never offers one; the added list does
//
// An empty list is the default for every box. Only claude chats take added
// models — they ride its Anthropic-shaped transport.
void test("An empty list is the default for every box.", async (t) => {
  t.check(isChatModelAllowed("claude", { model: kimi.id, added: [] }), false);

  t.check(isChatModelAllowed("claude", { model: kimi.id, added: [kimi] }), true);

  t.check(isChatModelAllowed("codex", { model: kimi.id, added: [kimi] }), false);

  t.check(chatModelOptions("claude", [kimi]).at(-1)?.label, "Kimi K2");
});

// ## A removed pick is kept, not quietly replaced
//
// A chat that explicitly picked a model the owner later removed keeps that pick.
// Following the box default instead would change who answers without anyone
// choosing it; the spawn refuses with the fix (below). A follower is unaffected.
void test("A chat that explicitly picked a model the owner later removed keeps that pick.", async (t) => {
  t.check(
    [
      resolveEffectiveModel({ engine: "claude", pinned: sonnet, added: [] }, { kind: "explicit", model: kimi.id }),
      resolveEffectiveModel({ engine: "claude", pinned: sonnet, added: [] }, { kind: "follow" }),
    ].map((r) => ({ ...r, model: named(r.model) })),
    [
    {
      model: "moonshotai/kimi-k2-0905:exacto",
      source: "explicit",
    },
    {
      model: "claude balanced",
      source: "default",
    },
  ],
  );

  t.check(chatModelForEngine("claude", kimi.id), "moonshotai/kimi-k2-0905:exacto");

  t.check(chatModelLabel("claude", { model: kimi.id, added: [] }), "moonshotai/kimi-k2-0905:exacto (removed in admin)");
});

// ## Background work follows an OpenRouter default
//
// An added model has no tier. On a box whose default is an OpenRouter model, the
// box's two slots stand in for the tier table (boxholder, 2026-10-15): the small
// model takes `efficient` and `balanced`, the default takes `strong` and
// `strongest`. An unpinned small slot is the default itself, so nothing in the
// background quietly needs a Claude login.
void test("An added model has no tier.", async (t) => {
  const deepseek = { id: "deepseek/deepseek-v3.2", label: "DeepSeek" };
  const added = [kimi, deepseek];
  const tiers = (small: string) => (["efficient", "balanced", "strong", "strongest", "haiku"] as const)
    .map((name) => named(resolveTierModel({ engine: "claude", name, boxDefault: kimi.id, small })));

  t.check(resolveSmallModelForEngine({ engine: "claude", pinned: null, added, boxDefault: kimi.id }), "moonshotai/kimi-k2-0905:exacto");

  t.check(resolveSmallModelForEngine({ engine: "claude", pinned: deepseek.id, added, boxDefault: kimi.id }), "deepseek/deepseek-v3.2");

  t.check(tiers(deepseek.id), [
    "deepseek/deepseek-v3.2",
    "deepseek/deepseek-v3.2",
    "moonshotai/kimi-k2-0905:exacto",
    "moonshotai/kimi-k2-0905:exacto",
    "deepseek/deepseek-v3.2",
  ]);

  // A small slot pinned to a Claude model is the owner's choice: the lower tiers
  // follow it, and those runs need a Claude login.

  t.check(tiers(haiku), [
    "claude efficient",
    "claude efficient",
    "moonshotai/kimi-k2-0905:exacto",
    "moonshotai/kimi-k2-0905:exacto",
    "claude efficient",
  ]);

  // Other boxes keep the tier table. A Codex box cannot run an added model, so an
  // OpenRouter small pin falls through to its own efficient tier.

  t.check(
    [
      named(resolveTierModel({ engine: "claude", name: "strong", boxDefault: null, small: haiku })),
      named(resolveTierModel({ engine: "claude", name: "strong", boxDefault: sonnet, small: haiku })),
      resolveTierModel({ engine: "claude", name: "strong", boxDefault: glm, small: haiku }),
      resolveTierModel({ engine: "codex", name: "strong", boxDefault: sol, small: haiku }),
      resolveSmallModelForEngine({ engine: "codex", pinned: deepseek.id, added, boxDefault: sol }),
    ],
    [
    "claude strong",
    "claude strong",
    glm,
    sol,
    resolveProcedureModel({ engine: "codex", model: "efficient" }),
  ],
  );
});

// ## Box config: the list, the default, and the small slot
//
// A malformed entry is dropped with a warning; the rest survive. An added model
// may be the box default and the small-pass model.
void test("A malformed entry is dropped with a warning; the rest survive.", async (t) => {
  const box = await boxWith({
    agentModel: kimi.id,
    smallModel: kimi.id,
    openrouterModels: [kimi, { id: "not an id", label: "x" }, { id: "qwen/qwen3-coder", label: "" }, { ...kimi, label: "dup" }],
  });
  const warnings = consoleLines(t, "warn");
  // Each load of the config logs the two dropped entries, so the owner can find them:
  const dropped = [
    'Box config openrouterModels entry {"id":"not an id","label":"x"} is not {id, label} with an OpenRouter id — ignoring it.',
    'Box config openrouterModels entry {"id":"qwen/qwen3-coder","label":""} is not {id, label} with an OpenRouter id — ignoring it.',
  ];
  t.check(await loadAddedModels(box.root), [
    {
      id: "moonshotai/kimi-k2-0905:exacto",
      label: "Kimi K2",
    },
  ]);
  t.check(warnings(), dropped);

  t.check(await loadBoxModel(box.root), "moonshotai/kimi-k2-0905:exacto");
  t.check(warnings(), dropped);

  t.check(await loadSmallModel(box.root), "moonshotai/kimi-k2-0905:exacto");
  t.check(warnings(), dropped);

  await box.cleanup();
});

// A default that names a model no longer in the list is not a policy the box
// can run, so it reads as none.
void test("A default that names a model no longer in the list is not a policy the box ca...", async (t) => {
  const box = await boxWith({ agentModel: kimi.id });
  const warnings = consoleLines(t, "warn");
  t.check(await loadBoxModel(box.root), null);
  t.check(warnings(), ['Box config agentModel "moonshotai/kimi-k2-0905:exacto" is not a model any engine offers — ignoring it.']);

  await box.cleanup();
});

// ## The spawn gate
//
// `providerEnvAdditions` is what every spawn path calls. A first-party model
// needs nothing.
void test("providerEnvAdditions is what every spawn path calls.", async (t) => {
  const box = await boxWith({});
  t.check(
    [
      await providerEnvAdditions({ boxRoot: box.root, model: opus, purpose: "test" }),
      await providerEnvAdditions({ boxRoot: box.root, model: null, purpose: "test" }),
      isThirdPartyModel(opus),
      isThirdPartyModel(kimi.id),
    ],
    [
    null,
    null,
    false,
    true,
  ],
  );

  await box.cleanup();
});

// A key alone runs nothing. The refusal names where to add the model.
void test("A key alone runs nothing.", async (t) => {
  const box = await boxWith({});
  await grantKey(box.root);
  t.check(await refusal(() => providerEnvAdditions({ boxRoot: box.root, model: kimi.id, purpose: "test" })), "OpenRouterSetupError: This run uses the OpenRouter model moonshotai/kimi-k2-0905:exacto, which is not added for this box. Add it in Admin → OpenRouter models, or pick another model.");

  await box.cleanup();
});

// An added model without a key refuses too, naming the key setup.
void test("An added model without a key refuses too, naming the key setup.", async (t) => {
  const box = await boxWith({ openrouterModels: [kimi] });
  t.check(
    await refusal(() => providerEnvAdditions({ boxRoot: box.root, model: kimi.id, purpose: "test" })),
    'OpenRouterSetupError: This run uses the OpenRouter model moonshotai/kimi-k2-0905:exacto, but no usable OpenRouter key is available for this box (No secret named "openrouter" exists on this machine. It can be declared (bbx secrets declare openrouter --access agent|server --note ...), but only the boxholder can supply its value.). Add one in Admin → Secrets and grant it to this box.',
  );

  await box.cleanup();
});

// Both present: the run gets the endpoint, the key, a blank `ANTHROPIC_API_KEY`,
// and every Claude Code model role pinned to the chosen model, so no background
// call goes out under a `claude-*` id on this key.
void test("Both present:", async (t) => {
  const box = await boxWith({ openrouterModels: [kimi] });
  await grantKey(box.root);
  const env: Record<string, string | undefined> = { KEEP: "yes" };
  const additions = await providerEnvAdditions({ boxRoot: box.root, model: kimi.id, purpose: "test", env });
  t.check(Object.keys(additions ?? {}).filter((k) => !(k in openRouterChatEnv({ key: "k", model: kimi.id }))), [
    "DISABLE_TELEMETRY",
    "DISABLE_ERROR_REPORTING",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
  ]);

  t.check([env.KEEP, env.ANTHROPIC_BASE_URL, env.ANTHROPIC_API_KEY, env.ANTHROPIC_DEFAULT_HAIKU_MODEL, env.CLAUDE_CODE_SUBAGENT_MODEL], [
    "yes",
    "https://openrouter.ai/api",
    "",
    "moonshotai/kimi-k2-0905:exacto",
    "moonshotai/kimi-k2-0905:exacto",
  ]);

  await box.cleanup();
});

// ## Claude Code telemetry: always off on third-party models, a box setting otherwise
//
// Claude Code treats a custom `ANTHROPIC_BASE_URL` as the Claude API, so its
// usage metrics would still go to Anthropic. Every run on a non-Claude model
// turns them off, together with error reports and the rest of the CLI's
// nonessential traffic. The seam adds the flags for any provider that sets an
// endpoint, so a new provider gets them too. A first-party run follows the box's
// `claudeCodeTelemetry`, which is on unless the owner turns it off.
void test("Claude Code treats a custom ANTHROPICBASEURL as the Claude API, so its usage...", async (t) => {
  const flags = ["DISABLE_TELEMETRY", "DISABLE_ERROR_REPORTING", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"];
  async function flagsByModel(config: Record<string, unknown>) {
    const box = await boxWith({ openrouterModels: [kimi], ...config });
    await grantKey(box.root);
    await setSecret({ name: "glm", value: "placeholder-glm-key" });
    await grantSecret({ slug: await boxSlug(box.root), name: "glm", access: "server" });
    const seen: string[] = [];
    for (const model of [kimi.id, glm, opus, null]) {
      const additions = await providerEnvAdditions({ boxRoot: box.root, model, purpose: "test" });
      seen.push(flags.map((f) => additions?.[f] ?? "-").join(","));
    }
    await box.cleanup();
    return seen;
  }

  t.check(await flagsByModel({}), ["1,1,1", "1,1,1", "-,-,-", "-,-,-"]);

  // Turned off, a first-party run gets the two telemetry flags but not
  // `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`: the setting covers telemetry, and
  // that variable also stops checks the owner did not ask to stop. A value the
  // loader does not recognize reads as off.

  t.check(await flagsByModel({ claudeCodeTelemetry: "off" }), ["1,1,1", "1,1,1", "1,1,-", "1,1,-"]);

  const warnings = consoleLines(t, "warn");
  t.check(await flagsByModel({ claudeCodeTelemetry: "maybe" }), ["1,1,1", "1,1,1", "1,1,-", "1,1,-"]);
  // The loader tells the owner the setting was not understood (once per config read):
  t.check(warnings(), Array.from({ length: 2 }, () => '[box-config] Treating invalid claudeCodeTelemetry value as off: "maybe"'));
});

// ## No cost figure for third-party runs
//
// The SDK prices every turn as Claude, which overstated OpenRouter spend 5–20×
// in the spike. A wrong number is worse than none, so a third-party run's
// result carries no `total_cost_usd`. First-party runs keep theirs.
void test("The SDK prices every turn as Claude, which overstated OpenRouter spend 5–20×...", async (t) => {
  const { adaptBackendMessage } = await import("../../../src/core/chat/session/messages.js");
  const result: SDKResultSuccess = {
    type: "result", subtype: "success", is_error: false, result: "", duration_ms: 1, duration_api_ms: 1,
    num_turns: 1, stop_reason: "end_turn", total_cost_usd: 0.25, modelUsage: {},
    usage: {
      input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0,
      cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
      server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 },
      service_tier: "standard", inference_geo: "us", iterations: [], speed: "standard",
      fallback_credit: null, output_tokens_details: { thinking_tokens: 0 },
    },
    permission_denials: [], session_id: "s", uuid: randomUUID(),
  };
  const costOf = (model: string) => {
    const adapted = adaptBackendMessage(result, { model });
    assert.ok(adapted?.type === "result");
    return adapted.total_cost_usd ?? "none";
  };
  t.check([kimi.id, glm, opus].map(costOf), [
    "none",
    "none",
    0.25,
  ]);
});

// ## A live chat stops on its next turn after removal
//
// The spawn gate alone is not enough: a running subprocess keeps the provider
// env it started with. So each turn on a live third-party run re-checks. Once
// the owner removes the model, the next turn is refused with the fix, the run is
// closed, and nothing further is sent to OpenRouter.
void test("The spawn gate alone is not enough:", async (t) => {
  t.teardown(async () => {
    try {
      session.stop();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const { ChatSession } = await import("../../../src/core/chat/session/run/core.js");
  const { createFakeChatBackend } = await import("../../../src/services/claude-chat/core.js");
  const { tick } = await import("../../helpers/chat-session-spawner-helpers.js");
  const { clearBoxConfigCache } = await import("../../../src/core/box/config.js");

  const box = await boxWith({ openrouterModels: [kimi] });
  await grantKey(box.root);
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend });
  const errors: string[] = [];
  session.on("error", (e: Error) => errors.push(e.name));
  session.setModel(kimi.id);

  await session.send("first");
  await tick();
  backend.lastRun()?.emitResult();
  await tick();
  const run = backend.lastRun();
  t.check([backend.runs.map((r) => r.startOptions.model), run?.startOptions.env?.ANTHROPIC_BASE_URL], [
    ["moonshotai/kimi-k2-0905:exacto"],
    "https://openrouter.ai/api",
  ]);

  await writeFile(join(box.root, "_config/box.json"), JSON.stringify({}));
  clearBoxConfigCache(box.root);
  const refusals = consoleLines(t, "error");
  const sent = await session.send("second");
  await tick();
  t.check([sent, errors, run?.sent, run?.closed, backend.runs.map((r) => r.startOptions.model)], [
    false,
    ["OpenRouterSetupError"],
    // The turn's header carries the local time.
    [[{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}"/>\nfirst` }]],
    true,
    ["moonshotai/kimi-k2-0905:exacto"],
  ]);

  // The next attempt cold-starts into the same refusal. It does not fall back to
  // the box default.

  const again = await session.send("third");
  await tick();
  t.check([again, errors, backend.runs.map((r) => r.startOptions.model)], [
    false,
    ["OpenRouterSetupError", "OpenRouterSetupError"],
    ["moonshotai/kimi-k2-0905:exacto"],
  ]);
  // The cold start's refusal is also logged, so the server log shows why the chat stopped:
  t.check(refusals(), ["[chat-preflight] run refused: This run uses the OpenRouter model moonshotai/kimi-k2-0905:exacto, which is not added for this box. Add it in Admin → OpenRouter models, or pick another model."]);
});
