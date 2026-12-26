// # Portable procedure model tiers
//
// Procedure cards express provider-relative policy. The same tier resolves to the
// configured engine's native model family; legacy Claude-shaped values remain
// aliases so existing box cards keep loading.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import {
  modelTier,
  resolveProcedureModel,
} from "../../src/shared/agent-models.js";

// ## Native mappings
//
// Each engine has four distinct tiers; Codex's `strongest` is Astra.
void test("Each engine has four distinct tiers; Codex's strongest is Astra.", async (t) => {
  t.check(
    [
      resolveProcedureModel({engine: "claude", model: "efficient"}),
      resolveProcedureModel({engine: "claude", model: "balanced"}),
      resolveProcedureModel({engine: "claude", model: "strong"}),
      resolveProcedureModel({engine: "claude", model: "strongest"}),
      resolveProcedureModel({engine: "codex", model: "efficient"}),
      resolveProcedureModel({engine: "codex", model: "balanced"}),
      resolveProcedureModel({engine: "codex", model: "strong"}),
      resolveProcedureModel({engine: "codex", model: "strongest"}),
    ],
    [
    str`claude-haiku-${any(String)}`,
    str`claude-sonnet-${any(String)}`,
    str`claude-opus-${any(String)}`,
    str`claude-fable-${any(String)}`,
    str`gpt-${any(String)}-luna`,
    str`gpt-${any(String)}-terra`,
    str`gpt-${any(String)}-sol`,
    str`gpt-${any(String)}-astra`,
  ],
  );
});

// ## Legacy aliases
void test("Legacy aliases", async (t) => {
  t.check(
    [
      resolveProcedureModel({engine: "claude", model: "haiku"}),
      resolveProcedureModel({engine: "claude", model: "sonnet"}),
      resolveProcedureModel({engine: "claude", model: "opus"}),
      resolveProcedureModel({engine: "claude", model: "fable"}),
      resolveProcedureModel({engine: "codex", model: "haiku"}),
      resolveProcedureModel({engine: "codex", model: "sonnet"}),
      resolveProcedureModel({engine: "codex", model: "opus"}),
      resolveProcedureModel({engine: "codex", model: "fable"}),
    ],
    [
    str`claude-haiku-${any(String)}`,
    str`claude-sonnet-${any(String)}`,
    str`claude-opus-${any(String)}`,
    str`claude-fable-${any(String)}`,
    str`gpt-${any(String)}-luna`,
    str`gpt-${any(String)}-terra`,
    str`gpt-${any(String)}-sol`,
    str`gpt-${any(String)}-astra`,
  ],
  );
});

// ## Retired GLM ids
//
// A stored `glm-*` pin is an unknown id: no tier, so box config ignores it with a warning.
void test("a glm id is an unknown model", async (t) => {
  t.check(modelTier("glm-5.3"), null);
});
