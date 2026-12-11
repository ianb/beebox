# Dev Scripts

Stand-alone CLI tools that aren't part of the running app. Each is run manually or on a periodic cadence; none are imported elsewhere. The knowledge-audit harness has internal structure (`lib/`, `reports/`, `knowledge-audits.yaml`); the others are single files.

| Script | What it does | Full doc |
|--------|--------------|----------|
| `knowledge-audit.ts` | Runs YAML-defined tests against a real box agent, or (`--dev`) a headless Claude Code session in this checkout | `docs/testing/knowledge-audits.md` |
| `build-eval/` | Has a box agent build from a person's request against a local fixture site, then runs what it built through `bbx tick` and checks notices (`pnpm build-eval list`) | `docs/testing/build-evals.md` |
| `codex-protocol.ts` | Upgrade check for the Codex app-server protocol the chat backend uses: generates the pinned binary's definitions and fails if a message or field the backend reads changed; run on each `@openai/codex` bump (`pnpm codex-protocol`) | `docs/implemented-plans/codex-chat-app-server.md` |
| `pi-smoke.ts` | Live smoke for the pi engine on real OpenRouter models, in a throwaway box; rerun on each pi upgrade (`pnpm pi-smoke [model ...]`) | `docs/pi-engine.md` |
| `prompt-report.ts` | Generates `src/dev/reports/prompt-report.md` (system-wide prompt inventory, gitignored) | `docs/development/maintenance.md` |
| `prompt-viewer.ts` | Generates data for the `dev/prompts/` browser page: static inventory + assembled situations + duplication scan + a tracked size ledger. Shares `lib/prompt-inventory.ts` with `prompt-report.ts` (`pnpm prompt-viewer --box <path>`) | `docs/development/maintenance.md` |
| `agent-context.ts` | Renders the complete assembled context a box agent gets in one situation (chat/chat-thread/reactor), layer by layer with word counts (`pnpm agent-context chat --box <path>`) | `docs/prompts/review.md` |
| `doc-graph.ts` | Generates `docs/doc-graph.md` (cross-reference graph + orphan/broken-ref report) | `docs/development/maintenance.md` |
| `doc-check.ts` | Enforcement twin of doc-graph: exits nonzero on broken refs, live-area orphans, duplicate `issues/` basenames, or a public file linking into `private-issues/` (lexical, never auto-fixed — lib: `private-link-check.ts`); run by pre-commit on any .md commit. `--fix` repairs decayed links via unique-basename lookup (lib: `doc-link-repair.ts`) | `docs/README.md` |
| `doc-graph-html.ts` | Generates `docs/doc-graph.html` — narrative showcase of the doc system (onboarding rings + topic pillars). Shares the data layer (`doc-graph-data/data.ts`) with `doc-graph.ts`. | — |
| `generate-doc-images.ts` | Generates illustrations for `docs/architecture/` | `docs/architecture/AGENTS.md` |
| `csp-digest.ts` | Digests the JSONL CSP violation log (incremental via per-box cursor) | `docs/content-security-policy.md`, `docs/scheduled/csp-violation-review.md` |
| `csp-report.ts` | Local macOS runner: gathers CSP logs (all local boxes + prod over SSH), writes+opens an HTML report every run, notifies only on new violations or newly-clean/harden-ready. Runner-owned state in `scratch/csp-report-state.json` (separate from csp-digest's cursors) | `docs/scheduled/csp-violation-review.md` |
| `perf/` | Page-load and box-start measurement: `pnpm perf:hub` (local production-shaped hub + edge stand-in), `perf:load` (CDP browser runs, milestones, waterfalls), `perf:compare`, `perf:serve-start` (cold `bbx serve` phases, CPU profile by source owner), `perf:test-floor` (per-test-process cost by layer), `perf:cli-start` (`bbx` verb load time) | `docs/development/performance.md` |

To add a new script here: register it as a `scripts` entry in `package.json` (invoke via `pnpm <name>`) so knip recognizes it as an entry point, and document it in the table above.
