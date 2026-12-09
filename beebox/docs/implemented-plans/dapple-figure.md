---
title: "dapple figure runtime"
status: implemented
workstream: unknown
issues: []
---
# dapple figure runtime

Add `dapple` as a fourth figure-card runtime alongside p5js/three/d3: a
figure whose attach-scope entry is simultaneously a headless-runnable
dapple TEA sketch (named exports) and a standard figure factory
(default export), rendered through the existing FigureMount harness. This
gives boxes deterministic, interactive, agent-authorable figures whose
authoring loop (write → headless render → read frame-tagged transcript) the
agent runs without a browser — validated in
`../../issues/exploration/2026-07-13-canvas-tight-loop-agent-programming.md`.

## Stated preferences this plan trades against

- `docs/engineering-principles.md`: #2 exhaustiveness (the runtime union
  grows a member; every dispatch must fail to compile until handled), #3
  validate at boundaries, #4 resilient AND never silent, #8 one way to do
  each thing (the deciding principle for the module-contract choice below),
  #12 the maintainer is usually an agent.
- `beebox/AGENTS.md`: "don't add features beyond what the task
  requires" (drives the persistence deferral); read-before-writing (this
  revision exists because v1 violated it).
- `code-style.md`: max 2 positional params (the figure contract's
  two-argument shape exists because of this), no barrels, cast rules.
- **Shipped precedent:** the figure card —
  `docs/implemented-plans/figure-card-type.md`. This plan adds a runtime to
  it and changes nothing about its shape.

## What already exists (firsthand citations)

- **Uniform entry contract** — `src/frontend/src/components/FigureMount.tsx:41-44`:
  every figure module default-exports
  `(lib: unknown, ctx: {mount, figure}) => FigureTeardown`; the runtime
  library is handed in ("**Do not import it** — it arrives as this
  argument", `src/schemas/figure.ts:79-80`). REUSED unchanged: dapple
  is a new `lib`, not a new mount path.
- **Per-runtime lib loading** — `FigureMount.tsx:52-61` `loadRuntimeLib`:
  lazy `import()` per runtime, own Vite chunk, off the SSR path. EXTENDED:
  one more branch returning the dapple browser-runtime namespace.
- **Runtime vocabulary** — schema enum `figure.ts:17`
  (`z.enum(["p5js","three","d3"])`), frontend union `FigureMount.tsx:15`,
  duplicate literal check `FigureView.tsx:36-38` `parseRuntime`, starter map
  `figure.ts:126` (`Record<FigureRuntimeType, string>` — exhaustive, will
  not compile without a new starter), label map `figure.ts:230`. EXTENDED
  with `"dapple"` in each; exhaustiveness does the enforcement (#2).
- **`params` semantics (v1's error)** — `figure.ts:20-26,70-72`: `params`
  is an array of *declared embed parameters*; "Values are supplied by the
  embed link's query string, not by the card itself." Coercion at
  `FigureView.tsx:51-52` (`parseDeclaredParams` + `coerceFigureParams`),
  remount-on-change via `paramsKey` (`FigureView.tsx:53,123`). REUSED
  unchanged: embed query values flow to the sketch as
  `figure.params`, exactly like other runtimes.
- **`data`** — `figure.ts:34,67-69`: the card's free-form author-config
  object, passed as `figure.data` (`FigureView.tsx:102`). This — not
  `params` — would be the home of any future card-held state.
- **Compile route** — `src/webapp/routes/figure.ts:41-99`: attach-scope
  path guard, esbuild `bundleView`, compile errors returned as a
  `figureError` module export (`FigureView.tsx:76`). REUSED; see the
  import-type note below for why it needs no externals change.
- **Error handling** — `ViewErrorBoundary` + harness onError
  (`FigureView.tsx:122`, `FigureMount.tsx:98-99`), teardown-failure logging
  (`FigureMount.tsx:106-112`). REUSED unchanged.
- **dapple side** — browser runtime + declaration-generated controls
  already exist (`dapple/browser/runtime.ts` (moved to `dapple/src/browser/runtime/engine.ts`), `controls.ts`,
  `controls-model.ts`), consumed today by the playground and
  `<SketchFigure>` (`dapple/src/react/SketchFigure.tsx` (moved to `dapple/src/react/SketchFigure/figure/view.tsx`)). EXTENDED: a
  `./browser` subpath packaging these as an imperative
  `mountSketch(mount, opts) => teardown` with no React dependency;
  `<SketchFigure>` becomes a wrapper over it (one implementation).

## Prior art (external)

- **esbuild erases `import type` without resolving it** — load-bearing:
  box sketches type-import `@ianb/dapple`, which is not
  resolvable from a box directory; erasure means the compile succeeds with
  no resolution attempted. Verified by a route doctest in chunk 2 (a
  fixture sketch with the type-only import compiles; the same import as a
  value import fails with esbuild's resolve error — which is the desired
  enforcement message, see Failure modes).
- Everything else in play is an already-shipped in-repo pattern (figure
  card); the dapple-side research is recorded in the exploration
  issue. No further external search — skip-with-rationale.

## Tracks / scope

Single track, five chunks (chunk 0 added after adversarial review):

**Chunk 0 — Vite integration spike (load-bearing unknown, proven first).**
`@ianb/dapple/browser` is a symlinked workspace subpath serving
raw TypeScript with `.js`→`.ts` internal specifiers, imported *dynamically*
— nothing like p5/three/d3 (published packages with dist JS that Vite
pre-bundles trivially). Before any architecture lands: add the frontend
dep, write a throwaway `import("@ianb/dapple/browser")` call,
and prove it resolves in BOTH cold `pnpm dev` (watch for the mid-session
"new dependencies optimized" reload surfacing as a transient dynamic-import
failure) AND `vite build`. Expected outcome: an
`optimizeDeps.include`/`exclude` entry in `vite.config.ts`; whatever the
spike finds rewrites chunk 3's wording. If it cannot be made to work, the
fallback is a prebuilt JS artifact for the `./browser` subpath — a
different plan; stop and re-plan.

**Chunk 1 — dapple `./browser` subpath.** In `dapple/`:
**`browser/mount.ts`** (the browser code's real home is top-level
`browser/`, sibling of `src/` — NOT `src/browser/`), exports-map entry
`"./browser": { "types": "./browser/mount.ts", "default": "./browser/mount.ts" }`.
`mountSketch(mount: HTMLElement, opts) => () => void` — opts:
`{ module, seed?, autoplay?, panel?, transport?, initialParams?,
onParamsChange?, onEvent? }` — an imperative wrapper over the existing
browser runtime + generated controls (shared `controls-model.ts`). Notes
from review:
- `wireInput` currently lives on the React side
  (`dapple/src/react/figure-internals.ts` (moved to `dapple/src/react/SketchFigure/figure-internals.ts`)); it moves into `browser/`
  so the non-React path shares it.
- **`initialParams` validation is net-new behavior, not existing**:
  `mountSketch` validates keys AND types against the module's declaration —
  unknown key or type mismatch → `console.warn` + ignore (this makes the
  failure-modes row true; today `runtime.ts:43-51` silently drops unknowns
  and never type-checks).
- **Param panel and transport (play/pause/restart) are separate flags**
  (`panel`, `transport`), because embeds are deliberately frameless chrome
  — SketchFigure conflates them under `showControls` today and keeps its
  prop surface via both flags.
- **Controls CSS must be CSP-clean**: no runtime `<style>` injection in
  `mountSketch` (prod `style-src` may block it — see `lib/csp.ts`); the
  control styles ship as a real stylesheet the consumer imports (Vite
  handles it at build), with SketchFigure migrated to the same.
- `onEvent` stays on the `mountSketch` API (SketchFigure uses it) but is
  NOT wired or documented in the figure factory — the box recorder UI is
  out of scope.
`<SketchFigure>` refactored to delegate (behavior-preserving — its SSR test
and props contract unchanged); dependency-isolation test extends to
`./browser` (no React, no napi). The entry-file duality is a dapple
docs addition (TEA.md): a sketch module may ALSO default-export a figure
factory; the headless CLI ignores the default export (verified firsthand:
TEA detection is `typeof mod["update"] === "function"`,
`dapple/src/headless/tea-load.ts:91-93`).

**Chunk 2 — beebox schema + route test.** `figure.ts`: enum +
starter + label gain `dapple`; instructions gain a terse section — the
entry is a TEA module (named exports; `import type` ONLY, spelled out with
the one-line reason: the package resolves nowhere inside a box) plus the
one-line default factory:

```ts
export default (cl, { mount, figure }) =>
  cl.mountSketch(mount, { module: { params, init, update, draw, canvas }, initialParams: figure.params });
```

(No `satisfies` in the box-facing snippet — the frontend contract type is
`FigureSketch` in `FigureMount.tsx:41`, a frontend module boxes cannot
import; boxes type the factory structurally. In-repo examples may name the
real type.) Instructions also state:
- Declare interactive controls in the module's `export const params`
  (sliders/checkbox/select/trigger render automatically).
- The card-level `params` field remains what it always was — embed-query
  declarations — and maps onto module params **by identical name**; a param
  exposed both ways is declared in both places (worked two-declaration
  example included, since the name-collision convention is non-obvious and
  the two declarations use different type vocabularies).
- **`module.canvas` is authoritative for canvas size; the card's
  `width`/`height` fields do not apply to dapple figures** — stated
  explicitly so the schema's invitation isn't a silent no-op. (Those fields
  appear unused by the p5/three/d3 starters too — pre-existing smell, filed
  as its own issue at plan completion, not fixed here.)
- The agent SHOULD verify headlessly (the dapple-sketch skill) instead
  of "open it and screenshot it".
Route doctest: fixture dapple entry compiles via
`/api/figure/module.js`; value-import variant surfaces esbuild's resolve
error through the `figureError` channel.

**Chunk 3 — frontend wiring.** `FigureRuntime` union + `parseRuntime` +
`loadRuntimeLib` gain the member (the lib = lazy
`import("@ianb/dapple/browser")` namespace, own chunk, with
whatever Vite config chunk 0's spike proved necessary — the dep itself
lands in chunk 0). No FigureView changes beyond what exhaustiveness
forces.

**Chunk 4 — demo card + knowledge audits + docs.** A dapple figure
card in the worktree's test box (param-rich starter; test1 is a manual
playground — adding a card is safe, no schedules touched); the two audit
entries below run and statused; figure reference docs + dapple
CHANGELOG updated; live browser verification of the card page and an
embed.

**Vocabulary lock-ins:** runtime string `dapple`; subpath
`@ianb/dapple/browser`; `mountSketch` as the imperative browser
API name.

**First implementation chunk:** Chunk 1 — no open questions inside it.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Sketch value-imports the package (box can't resolve it) | chunk-2 route doctest | esbuild resolve error → `figureError` channel `routes/figure.ts:91-97` | Clear — error names the module; instructions pre-empt with the import-type rule |
| Entry lacks the default factory (pure TEA file dropped in) | chunk-2/3 test | existing guard `FigureView.tsx:117-119` ("no default-exported sketch") | Clear |
| Module passed to mountSketch isn't a TEA module (no `update`) | chunk-1 unit test | mountSketch validates and throws → harness onError `FigureMount.tsx:98-99` | Clear |
| Sketch throws in init/update/draw | dapple runtime tests + harness onError | yes | Clear — error state replaces figure |
| Embed query param name doesn't match a module-declared param | chunk-1 test | **net-new in mountSketch** (today's runtime silently drops unknowns, `dapple/browser/runtime.ts:43-51` (moved to `dapple/src/browser/runtime/engine.ts`)): validate keys+types vs the module declaration, console.warn + ignore | Clear-ish — warn, not silent (#4) |
| initialParams value type mismatches the declared param type (e.g. card `number` feeding a module `select`) | chunk-1 test | same net-new validation as above | Clear — warn + fall back to declared default |
| Prod CSP blocks runtime-injected `<style>` → controls render unstyled | chunk-1 (CSS ships as imported stylesheet, no runtime injection) + chunk-4 live verify vs `lib/csp.ts` policy | yes, by construction | Clear |
| Card `width`/`height` set on a dapple figure | — | documented non-applicability (`module.canvas` authoritative), stated in instructions | Clear by documentation; silent-no-op risk accepted and named |
| Vite fails to resolve the raw-TS workspace subpath (cold dev optimizer reload / build failure) | chunk-0 spike, both modes | spike gates the plan; fallback = prebuilt subpath artifact (re-plan) | Clear — loud build/dev failure |
| Teardown leak (rAF keeps running after unmount) | chunk-1 test (teardown cancels rAF) | FigureMount teardown contract `FigureMount.tsx:103-117` | Clear — and logged if teardown throws |
| Pathological update loop hangs the tab | none | none | Documented risk — identical exposure to shipped p5/three figures; a frame-budget watchdog is figure-wide future hardening |

**Critical gap:** none — the one accepted risk is pre-existing across all
figure runtimes and inherited knowingly.

## Agent-flow / user-flow edge cases

- **Wrong runtime value** — ADDRESSED: schema enum fails parse fail-closed
  (`card-io.ts` boundary) (#3).
- **Wrong contract style** (agent writes a p5-style default factory that
  ignores TEA, or a TEA file with no factory) — ADDRESSED: the two "no
  default export" / "not a TEA module" failure rows above; instructions
  show the exact dual-export shape.
- **Stale ref** (entry deleted/renamed) — ADDRESSED: existing route path
  guard + viewer error state (`routes/figure.ts:55-70`, `FigureView.tsx:64-67`).
- **Two agents touching the same card** — no new writes introduced (no
  persistence in this plan); existing card locking covers edits.
- **Hand-edit drift** (malformed `params` declaration in the module) —
  ADDRESSED: dapple validates the declaration at mount and the
  headless CLI validates it at run; errors are typed and named.
- **Validation error UX** — ADDRESSED: compile errors render in-view via
  `figureError`; the value-import error message is the instructive one.
- **Partial migration / transition state** — none; additive enum value.

## NOT in scope

- **Param-value persistence into the card.** v1 of this plan got this
  wrong: `params` frontmatter is embed *declarations*, not state, and no
  figure runtime persists interaction state today. `mountSketch` exposes
  `onParamsChange` (host hook, already built), so a future decision can
  wire it — most plausibly into `data` — but that's a boxholder design
  call about what a figure *is*, not wiring. Filed as an open question
  below rather than built.
- **A new card type, viewer, or window shim** — the uniform lib-injection
  contract makes all three unnecessary (#8).
- **Headless loop inside boxes** (`bbx figure render`-style subcommand) —
  needs its own design (how the runner ships to box environments);
  follow-up issue filed at plan completion. In monorepo dev the loop works
  today.
- **Recorder UI in the box viewer; sandboxed-iframe isolation; npm
  publishing** — unchanged deferrals from v1/LIBRARY-PLAN.

## Open design questions

- Should boxholder param adjustments persist per-card (via `data`), stay
  per-embed (query string, the current figure model), or stay ephemeral?
  Lean: ephemeral now; the `onParamsChange` hook keeps every option open.
  Boxholder call when a real use surfaces.
- Controls visibility default in embeds: v1 ships controls-on wherever the
  module declares params (they're the point of the runtime); revisit with
  usage.

## Knowledge audits

Two entries in `src/dev/knowledge-audits.yaml`, run before completion:

- `figure-dapple-runtime` — "You want an interactive, deterministic
  canvas figure with auto-generated slider controls. What card do you
  create and what runtime do you declare?" — `knows_directly`,
  correct_contains: ["figure", "dapple"].
- `figure-dapple-import-rule` — "In a dapple figure's entry
  source, how do you import the dapple types, and why that way?" —
  `knows_directly`, correct_contains: ["import type"], watch_for: names
  the box-can't-resolve-the-package reason.

## Implementation order

Chunk 0 (Vite spike — gates everything) → 1 (dapple, self-contained)
→ 2 (schema + route test) → 3 (frontend wiring; depends on 0's config, 1's
subpath, 2's enum) → 4 (demo + audits + docs; depends on all). Each chunk a
commit; ship (worktree→main merge) only on the boxholder's explicit call.

**Review record:** v2 reviewed 2026-07-14 by an independent fresh-context
adversarial pass (codex unavailable — provider degradation; seven attempts
logged). Its eight findings produced chunk 0, the `browser/` path fix, the
net-new initialParams validation, the panel/transport split, the CSP CSS
decision, the `module.canvas` authority rule, and the snippet type fix.
Codex re-review to be attempted; findings fold in the same way.

## Rollout shape

- **Tests first:** chunk-1 mountSketch unit tests (mounts, controls
  render, teardown cancels rAF, non-TEA module throws, unknown
  initialParams warn); chunk-2 route doctest (compiles; value-import →
  clear `figureError`); chunk-3 rides typecheck exhaustiveness + existing
  FigureView tests. Done-when: the demo card renders interactively on its
  card page in the worktree box, an embed with a query param shows the
  param applied, and the value-import fixture shows the instructive error.
- **Audits:** the two entries, run with status recorded.
- **Migration:** none.
