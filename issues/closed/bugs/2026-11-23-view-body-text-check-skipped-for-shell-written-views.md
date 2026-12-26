---
title: "A view that parses card text by hand passes `bbx view check` and the commit hook when it was written from the shell"
workstream: bug-burn-down
area: views
filed-by: agent
discovered-by: agent
discovered-in: worktree-chat-turn-speed — test chats that built a view (2026-11-22)
resolution: implemented
---

**Closed (implemented, 2026-12-26):** `bbx view check` now fails a view that renders card text without `<Markdown>`, and the box pre-commit check blocks a staged one. Views already committed do not block unrelated commits.

`box-docs/views.md` says a view must render card text with `<Markdown>`, and that any other read of `body` is "an error, reported when you save the view". The check is `lintViewMarkdown` in `beebox/src/core/views/markdown-check/core.ts`. It runs only from the agent edit hooks (`src/core/sdk-hooks.ts`, `src/cli/validate-hook/command.ts`), so it sees a view only when the agent writes it with the Write or Edit tool.

Agents often write a view with a shell heredoc. That path skips the hook, and nothing later runs the check.

Reproduced on a test box on 2026-11-23. A view that runs a regular expression over `c.body` was written with `cat > src/views/zz-probe.tsx`:

- `bbx view check` printed `✓ zz-probe` and exited 0.
- `git commit` accepted it.
- `lintViewMarkdown` called directly on the same file reported "line 12: reads `c.body` outside `<Markdown>`".

In the test chats this is how a view shipped that read recipe times out of body text and showed "no time set" for every recipe.

Possible fix: run `lintViewMarkdown` in `bbx view check` and in the box pre-commit check for staged views. Tension: views already committed in existing boxes may start to fail the commit check when they are next edited; the trick help rule handled the same case by checking only staged files.
