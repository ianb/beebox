---
name: dapple
description: Use when writing, changing, debugging, previewing or embedding a drawing made with @ianb/dapple, including an illustration, map, simulation or interactive figure.
---

# Drawing with dapple

A drawing made with dapple is a figure: a directory with `figure.ts` and
`dapple.json`. For `dapple` below use `npx dapple` or `pnpm dapple` from the project root.

1. Read `node_modules/@ianb/dapple/docs/start.md` whole before writing or
   changing a figure, or answering how to draw something. It shows two
   complete figures and holds the index of topic files.
2. Before using a feature (shapes, text, input, symbols, regions, sound,
   effects), open the topic file the index names. Do not guess calls or
   options from SVG, Canvas or p5, and do not search the project for them:
   dapple's names follow SVG's, but its rules are its own.
   For character motion, projected bodies or sprite animation, also read
   `node_modules/@ianb/dapple/for-agents/character-animation.md`.
   For hand drawings and cutouts, read
   `node_modules/@ianb/dapple/for-agents/hand-drawn-animation.md`.
   Claude can use `node node_modules/@ianb/dapple/for-agents/art.mjs pose` to delegate requested poses to Codex.
3. Declare the inputs the figure needs in `accepts`. Omit it for a still
   figure. Run `dapple manifest <figure-dir>` to refresh `dapple.json`.
4. See what the figure draws: `dapple run <figure-dir> --out out`, then
   read `out/transcript.md` for warnings.
   For several snapshots, run `dapple sheet out`
   and open `out/sheet.png`, then open individual snapshots only for a closer look.
   For a still, just open its one image.
   `dapple --help`
   lists the other commands; each command's `--help` names its doc section.
5. To put a figure in a page or a React app, read
   `node_modules/@ianb/dapple/USING.md`.

If the package lives elsewhere, run `dapple agent-setup` for the installed
paths. In a checkout, read `docs/start.md` and `USING.md` at its root and
run `pnpm cli` there.
