# Dev Scripts

Stand-alone CLI tools that aren't part of the running app. Each is run manually or on a periodic cadence; none are imported elsewhere. The knowledge-audit harness has internal structure (`lib/`, `reports/`, `knowledge-audits.yaml`); the others are single files.

| Script | What it does | Full doc |
|--------|--------------|----------|
| `knowledge-audit.ts` | Runs YAML-defined tests against a real box agent, or (`--dev`) a headless Claude Code session in this checkout | `docs/testing/knowledge-audits.md` |
| `build-eval/` | Has a box agent build from a person's request against a local fixture site, then runs what it built through `bbx tick` and checks notices (`pnpm build-eval list`) | `docs/testing/build-evals.md` |
| `replay-bench/` | Runs one job on several models or prompt wordings, each in a throwaway box it makes, and records speed, cost, the box diff and checks (`pnpm replay-bench list`, `run`, `report`). Real model calls | `docs/plans/fast-cheap-box.md` |
| `codex-protocol.ts` | Upgrade check for the Codex app-server protocol the chat backend uses: generates the pinned binary's definitions and fails if a message or field the backend reads changed; run on each `@openai/codex` bump (`pnpm codex-protocol`) | `docs/implemented-plans/codex-chat-app-server.md` |
| `pi-smoke.ts` | Live smoke for the pi engine on real OpenRouter models, in a throwaway box; rerun on each pi upgrade (`pnpm pi-smoke [model ...]`) | `docs/pi-engine.md` |
| `agent-context.ts` | Renders the complete assembled context a box agent gets in one situation (chat/chat-thread/reactor), layer by layer with word counts (`pnpm agent-context chat --box <path>`) | `docs/prompts/review.md` |
| `doc-graph.ts` | Generates `docs/doc-graph.md` (cross-reference graph + orphan/broken-ref report) | `docs/development/maintenance.md` |
| `doc-check.ts` | Enforcement twin of doc-graph: exits nonzero on broken refs, live-area orphans, duplicate `issues/` basenames, or a public file linking into `private-issues/` (lexical, never auto-fixed — lib: `private-link-check.ts`); run by pre-commit on any .md commit. `--fix` repairs decayed links via unique-basename lookup (lib: `doc-link-repair.ts`) | `docs/README.md` |
| `perf/` | Page-load and box-start measurement: `pnpm perf:hub` (local production-shaped hub + edge stand-in), `perf:load` (CDP browser runs, milestones, waterfalls), `perf:compare`, `perf:serve-start` (cold `bbx serve` phases, CPU profile by source owner), `perf:test-floor` (per-test-process cost by layer), `perf:cli-start` (`bbx` verb load time) | `docs/development/performance.md` |

To add a new script here: register it as a `scripts` entry in `package.json` (invoke via `pnpm <name>`) so knip recognizes it as an entry point, and document it in the table above.
