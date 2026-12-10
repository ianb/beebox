# Lint preset

A copy of the shared `personal-vibe-check` ESLint preset (version 0.6.0),
taken 2026-12-08 so this library lints on its own. It diverges freely: change
a rule here when the library needs it, with the same care as any rule change.
`eslint.config.ts` imports it directly, and `tsconfig.json` here checks both; the
TEA sketch rules stay in `eslint.config.ts`.
