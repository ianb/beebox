# Telling your agents about dapple

Run `dapple agent-setup` from the project root. Use `npx dapple` or
`pnpm dapple` with the package installed and `pnpm cli` in a checkout.
The printed paragraph uses the project lockfile to choose a command
and defaults to `npx dapple`. With no flags it prints instructions and
changes nothing. The goal is for a future agent to find `docs/start.md`
before writing or changing a figure, rendering snapshots or embedding it.

- **Project instructions** are the default. Paste the printed
  [paragraph](AGENTS-snippet.md) in `AGENTS.md` or `CLAUDE.md`, or use
  `dapple agent-setup --apply agents` to append it to `AGENTS.md` once.
  This creates `AGENTS.md` even if the project already has `CLAUDE.md`.
  In the [knowledge audit](https://github.com/ianb/dapple/blob/main/test/docs/knowledge-audit/README.md) the
  paragraph was always loaded. The print-mode runs did not invoke the skill.
- **Project skill**. Run `dapple agent-setup --apply skill` to link
  the package's [skill](skill/dapple/SKILL.md) in both project locations.
  Claude Code follows the link at `.claude/skills/dapple`. Codex and
  Antigravity read `.agents/skills/dapple`. Whether they follow symlinks
  is unverified. If a tool does not follow links, run
  `dapple agent-setup --apply skill --copy` to copy the folder to both
  locations. Links follow dependency updates. Copies do not.
- **Claude Code plugin**. This repository is the marketplace. Its one
  plugin in `for-agents/` links to the same skill under `skills/dapple`.
  After the marketplace is published, run these from the project root.

  ```sh
  claude plugin marketplace add ianb/dapple
  claude plugin install dapple@dapple --scope project
  ```

Other approaches work too. Ask a fresh agent which docs it should read
before drawing. Its answer should include the installed path to `docs/start.md`.

The owner asked for this entry on 13 December 2026: "an included chunk in
AGENTS.md that is a suggested installation procedure of sorts, a few
sentences to tell it when to go to the docs; or a skill doing the same".

For a character study, follow [From a moving body to a drawn character](character-animation.md).

For scans, cutouts and generated poses, see [Animate a drawing from paper](hand-drawn-animation.md).
