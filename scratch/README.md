# scratch/

Gitignored scratch space for throwaway artifacts — orientation docs the
agent writes to share with the user, intermediate outputs, dumps that
shouldn't enter version control.

**This README itself is tracked** (via the `!scratch/README.md` exception
in the root `.gitignore`) so the convention survives even when the
directory is otherwise empty. Everything else inside `scratch/` is
ignored by git.

## When to use this

- The agent writes a one-off reference doc the user wants delivered
  as a file but doesn't want as a permanent project doc.
- Quick reports, mined log summaries, diff snapshots — anything you'd
  otherwise be tempted to put in `/tmp` (don't).
- Drafts of something that *might* become a real doc once the shape
  is clear; promote to `docs/` (or another tracked location) once it
  earns its keep.

## When NOT to use this

- Anything that other contributors need to see → real docs / `docs/`.
- Anything that's part of an actively-used workflow → real code / scripts.
- Anything the agent needs to find in a future session → the monorepo-root
  `issues/` tree or auto-memory (the memory system survives across
  sessions; scratch files don't carry forward).

## Scratch versus temp

Implicit temp files — anything written through `os.tmpdir()`, `mkdtemp`, or
`mktemp` — go to the dev temp root, `~/.cache/beebox/tmp`, not here and not
macOS's `/var/folders`. Session launchers, scheduled runs, the dev router, a
SessionStart hook, and dev-mode `bbx` set `TMPDIR` to it, and a daily job
deletes entries idle for a week (`bin/lib/dev-tmp.ts`). Use `scratch/` for
output you mean to read or share; use the temp dir for anything a script can
throw away.

## Lifecycle

No cleanup policy inside a live checkout. When a worktree is removed, the
contents of its `scratch/` move to `~/.cache/beebox/culled-scratch/<name>-<UTC stamp>/`
and is deleted 14 days later; keep anything longer-lived somewhere tracked.
