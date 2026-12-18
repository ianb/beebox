---
title: "`MODEL_ID.astra` still resolves to `gpt-6.2-astra`; Codex 0.177.3 made GPT-6.3 Astra the default"
workstream: small-fixes-dec18
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-sdk-update — reviewing Codex 0.177.3
labels: [sdk-update]
resolution: implemented
---

**Closed (implemented, 2026-12-18):** MODEL_ID.astra is now gpt-6.3-astra (named in the pinned Codex 0.178.0 catalog; a codex exec turn on it answered); gpt-6.2-astra folds into it in the retired map.

Codex 0.177.3 (2026-12-11): *"GPT-6.3 Astra is now the default model in the
bundled catalog and is available on Amazon Bedrock and Google Vertex AI."*

`beebox/src/shared/model-ids.ts:25` sets `astra: "gpt-6.2-astra"`, so a box
that asks for Astra gets the older model once the Codex pin reaches 0.177.3
(settles 2026-12-13T23:26Z). The `sol` alias (`gpt-6.2-sol`, line 24) has no
newer release yet.

The change: point `astra` at the GPT-6.3 Astra model ID, and fold
`gpt-6.2-astra` into the alias in the legacy map below line 42, as was done for
Fable (`issues/closed/code-quality/2026-11-10-fable-alias-still-pins-fable-5-1.md`).
Confirm the exact model ID against the 0.177.3 catalog, and check that a box
Codex thread runs on it, before moving the alias.

**2026-12-13:** the Codex pin is now 0.177.3. Its bundled binary's catalog names
the model `gpt-6.3-astra`. The alias change is now live-relevant: box Codex
chats that ask for `astra` get `gpt-6.2-astra` while Codex's own default is
`gpt-6.3-astra`.
