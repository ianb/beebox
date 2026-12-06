---
title: "Inject the chat run's docs bootstrap from the server entry points"
status: implemented
workstream: test-select-memory
issues:
  - ../../../issues/closed/code-quality/2026-12-01-test-changed-selects-700-files-for-narrow-changes.md
---
# Inject the chat run's docs bootstrap from the server entry points

A chat run regenerates the box's docs before it starts. The chat run imports the
docs generator directly, so every test that starts a test server reaches every
command's docs in the import graph, and `pnpm test:changed` selects 226 tests
for any change to a command's docs. Measured with the import stubbed out: 40,
so 186 fewer. This plan passes the docs step
in from the server entry points instead, so the test server's import graph no
longer contains the docs generator. Production behavior does not change.

**Issues addressed:** `issues/code-quality/2026-12-01-test-changed-selects-700-files-for-narrow-changes.md`,
option 2 ("Break the fan-in in code"), chosen by the boxholder: "okay sure, 2".
This plan does the docs chain only. The schema registry fan-in is out of scope;
the issue's lean was to leave it, and the boxholder has not ruled on it
separately.
Searched the queue for `generateDocs`, `skipBootstrap`, `bootstrap`, and
`test:changed`: no other open issue covers this.

## Design

No design section: no person sees a difference. Production servers regenerate
docs at chat start as before; only the test server and the import graph change.

## Smallest fix and budget

Smallest fix: replace the session option `skipBootstrap?: boolean` with
`bootstrap?: ChatBootstrap | undefined`, and thread a required server option
`chatBootstrap: ChatBootstrap | null` from `createServer` to the chat registry.
One production module, `src/webapp/server-production.ts`, wraps
`startServer`/`createServer` with `chatBootstrap: generateDocs` as the default;
the CLI, the direct entry, and the `beebox/server` export import from it.

Estimate: source and tests about 150 changed lines, most of them deleting
`skipBootstrap: true` from 33 test files; authored docs 0; generated 0.

Spread of each changed signature:
- `ChatSessionOptions.skipBootstrap` — 55 occurrences in 35 files: 3 in `src/`
  (`options.ts`, `run/core.ts`, `registry/warm.ts`), the rest in `test/`
  (`grep -rn skipBootstrap src test ../bin`).
- `openChatRun` — one caller, `src/core/chat/session/run/core.ts:178`.
- `startServer` — six callers: `src/webapp/server-main.ts:44`,
  `src/cli/commands/serve.ts:213`, the `beebox/server` re-export
  (`src/exports/server.ts:7`), `test/webapp/auth.required.test.ts:130`,
  `test/helpers/maintenance-server-child.ts:8`, `test/helpers/socket-serve-child.ts:18`.
- `createServer` — `src/webapp/server/app.ts:343` (inside `startServer`),
  `test/helpers/test-server.ts:203`, `:295`,
  `test/webapp/routes/chat/send-dedup.durable-claim.test.ts:107`, and the
  re-export (`grep -rn "createServer(" src test`, filtered of `node:http` and
  vite hits).

## Stated preferences this plan trades against

- Boxholder: chose option 2, which keeps test selection complete
  ("This keeps the rule sound, but it changes product code").
- Memory "Bias toward strict": no server construction may forget the docs step
  silently. The internal `createServer`/`startServer` in `app.ts` require the
  `chatBootstrap` key (a function, or `null` to opt out), and one production
  module holds the default.
- Memory "Minimize invented concepts": the existing word is "bootstrap"
  (`options.ts:78`, "Skip the `generateDocs` bootstrap step inside `startRun`").
  The plan reuses it, and replaces the boolean instead of adding a second knob
  beside it.

## What already exists

- `src/core/chat/session/run/start-run.ts:20`
  `import { generateDocs } from "../../../docs-gen/generate/core.js";` and
  `:116-118` `if (!opts.skipBootstrap) { await generateDocs(opts.boxRoot).catch(...) }`.
  Rebuild: the call becomes `opts.bootstrap`.
- `src/core/chat/session/options.ts:78-83` declares `skipBootstrap?: boolean`.
- `src/core/chat/session/run/core.ts:181` passes
  `skipBootstrap: this.options.skipBootstrap === true`.
- `src/core/chat/session/registry/warm.ts:41` sets `skipBootstrap: true` for the
  prewarm probe.
- `src/webapp/routes/chat/register.ts:114-124` builds the only production
  `ChatSessionRegistry`; its `buildSessionOptions` sets no `skipBootstrap`, so
  every production chat run (and every test-server chat run) regenerates docs.
- `src/webapp/server-box-scope.ts:358` passes server options to
  `registerChatRoutes` (`prewarmChat`, `chatBackend`). Reuse: the new option
  travels the same way as `chatBackend`.
- `src/webapp/server-types.ts:86` `chatBackend?: ChatBackend | undefined;` in
  `InternalServerOptions` is the precedent for a test-shaped server option.
- `new ChatSession(` in `src/`: only `registry/core.ts:249`, `:319` and
  `registry/warm.ts:37` (`grep -rn "new ChatSession(" src`).

## Prior art (external)

No decision depends on an external premise. The one external fact, that the
esbuild metafile records a dynamic `import()` as an edge, was measured on
2026-12-05 in `bin/test-graph-closure.ts` work: a dynamic import would not cut
the edge, so the import must leave the module graph.

## Ontology

- **bootstrap** (existing word, `options.ts:78`): the step a chat run takes
  before it starts the backend, today `generateDocs(boxRoot)`. Now a function
  on `ChatSessionOptions`; absent means no step. It is NOT the box init
  (`initBox`) and NOT `docs-refresh.ts`.
- **chatBootstrap** (new server option): the bootstrap every chat session on
  this server uses. `null` means none. Points at **bootstrap**.

## Tracks / scope

### Track 1 — session option `bootstrap` replaces `skipBootstrap`

- **What:** `type ChatBootstrap = (boxRoot: string) => Promise<void>` in
  `options.ts`. `ChatSessionOptions.bootstrap?: ChatBootstrap | undefined`
  (`exactOptionalPropertyTypes` is on, `tsconfig.json:13`). `openChatRun` takes
  `bootstrap: ChatBootstrap | undefined` and calls it in place of
  `generateDocs`. The call and its `await` sit in one local `try/catch`, so a
  provider that throws synchronously is logged like one that rejects, and the
  run continues. `start-run.ts` no longer imports the docs generator.
- **Why:** the static import is the edge that puts the docs generator in every
  test server's graph (measured: stubbing it drops the docs reach from 226 tests
  to 40, and the `930418362` diff's selection from 239 to 53).
- **Direction:** delete `skipBootstrap` everywhere. `warm.ts` passes
  `bootstrap: undefined` explicitly. Tests delete `skipBootstrap: true`; their
  behavior is unchanged because absent now means "skip". Fixtures that build a
  registry or server without the option stop regenerating docs at chat start:
  `test/core/chat/session/run.test.ts` (`new ChatSession(box.root)`),
  `test/webapp/trpc/routers/actions.figure-out.test.ts:33` (a registry with
  only a backend), and every test-server test. Searched `test/` for
  `agent-guide`, `docs/generated`, and `generateDocs` in chat and server
  tests: none asserts on docs generated at chat start.
- **Vocabulary lock-ins:** `bootstrap`.
- **Depends on:** the `skipBootstrap` site list above (grep run 2026-12-05,
  55 hits in 35 files); `openChatRun` has one caller (`grep -rn "openChatRun(" src`:
  `run/core.ts:178` only).
- **First chunk:** Tracks 1 and 2 together in one commit. A Track-1-only state
  with `register.ts` importing `generateDocs` would keep the edge and still
  change the direct-registry tests, so it buys nothing.

### Track 2 — server option `chatBootstrap`

- **What:** `app.ts`'s `createServer` and `startServer` take
  `options: InternalServerOptions & { chatBootstrap: ChatBootstrap | null }`,
  with the options argument required. `server-box-scope.ts:358` passes it to
  `registerChatRoutes`, whose `buildSessionOptions` adds `bootstrap` when it is
  not null. New `src/webapp/server-production.ts` exports `startServer`,
  `createServer` (options optional, `chatBootstrap` defaults to `generateDocs`)
  and `DEFAULT_PORT`; `server-main.ts`, `cli/commands/serve.ts`, and
  `exports/server.ts` import from it instead of `app.ts`. Test callers of the
  `app.ts` functions pass `chatBootstrap: null`, or a spy;
  `test/helpers/test-server.ts` gains a `chatBootstrap` option, `null` by
  default.
- **Why:** `register.ts` is imported by `app.ts`, which the test server
  imports, so the default cannot live there or in `app.ts`.
- **Depends on:** `test/helpers/test-server.ts:25` imports `createServer` from
  `src/webapp/server/app.js`, not from `server-main.ts`, `serve.ts`, or
  `exports/server.ts` (read). In-repo users of `beebox/server`: only
  `test/exports.test.ts:14` (`grep -rn '"beebox/server"'`).
- **Done when:** `bin/test-graph.ts beebox/src/core/docs-gen/package-docs/bbx-commands-figure.ts`
  lists about 40 tests, none through `test/helpers/test-server.ts`.

## Could this be simpler?

Simplest version: `register.ts` passes `bootstrap: generateDocs`, and nothing
else moves. It fails the goal: `register.ts` is in the test server's graph, so
the edge stays. Next simplest: a module-level hook that `server-main.ts`
registers. It fails on strictness: an entry point that forgets to register
regenerates no docs and nothing says so. The required key on the internal
constructors makes an omission a type error, and one production module holds
the only default.

## Subplans

None: no sub-question needs its own design step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A server construction omits the docs step | Typecheck: the key is required on the internal constructors | Type error | Clear |
| A hop between server option and session drops the step | New test-server test with a spy `chatBootstrap` and a fake backend | Test fails | Clear |
| The production module loses its default | New unit test: `server-production.ts`'s options helper sets `generateDocs` | Test fails | Clear |
| `bootstrap` throws synchronously or rejects | New unit test on `openChatRun` | Local try/catch, logged | Logged, chat continues |
| A test relied on docs being regenerated at chat start | Searched `test/` for `agent-guide`, `docs/generated`, `generateDocs` in chat or server tests: none | n/a | n/a |

## Agent-flow / user-flow edge cases

Walk, production chat send:
1. `bbx serve` → `serve.ts:213` calls `server-production.ts`'s `startServer`, which
   adds `chatBootstrap: generateDocs` and calls `app.ts`'s `startServer`, which
   calls `createServer` at `app.ts:343`.
2. `app.ts:262` `registerBox(server, { ..., options })` → `server-box-scope.ts:358`
   `registerChatRoutes({ ..., chatBootstrap })`.
3. `register.ts:116` `buildSessionOptions` adds `bootstrap: chatBootstrap` when
   it is not null.
4. `registry/core.ts:242` spreads it into `new ChatSession`; `run/core.ts:178`
   passes `bootstrap` to `openChatRun`; `start-run.ts:116` calls it.
Way out: the run ends as before; nothing new is stored.

Walk, test server: `test-server.ts:203` `createServer({ ..., chatBootstrap: null })`
→ step 3 adds nothing → no docs step.

Other production chat paths (reviewer-traced, spot-checked): hub child
processes, systemd box units, and field-test launch `bbx engine serve`; CLI
`chat self-note`, capture, quick-capture, and bulk upload use the server's
registry. All reach step 1.

- Wrong tag / wrong field: ADDRESSED — one name per layer, typed.
- Stale ref, two agents, hand-edit drift, fabricated value, validation UX: not
  reachable — no stored state or agent-written value.
- Partial migration: ADDRESSED — both tracks land in one commit.
- Stored state that never clears: none stored.

## NOT in scope

- The schema registry fan-in: the issue's lean was to leave it, and the boxholder has not ruled on it separately.
- The remaining 40 tests that reach the command docs by other paths, for
  example `test/cli/commands/init.output.test.ts` through `runInit`
  (`src/cli/commands/init.ts:18`): real edges.

## Open design questions

None.

## Knowledge audits

No new agent-facing concept: this is server wiring.

## What will hold this after it ships

- Typecheck: the internal constructors require the key.
- A test-server test with a spy `chatBootstrap` and a fake backend: a chat send
  calls the spy once with the box root, before the backend starts.
- A unit test on `server-production.ts`: its options helper sets
  `chatBootstrap: generateDocs` when absent and keeps an explicit `null`.
- A unit test on `openChatRun`: a provider that throws synchronously and one
  that rejects are logged, and the run starts.

## Implementation order

1. Tracks 1 and 2 with their tests in one commit; typecheck; `pnpm
   layout-check` (new `src/webapp/server-production.ts` importing
   `core/docs-gen/generate/core.ts`); run the chat session and test-server
   tests; measure the graph under the memory watchdog.

## Rollout shape

Tests first for `openChatRun`'s bootstrap call. No data shape changes, no
migration.
