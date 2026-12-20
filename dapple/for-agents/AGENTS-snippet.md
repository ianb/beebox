## Drawings with dapple

This project's drawings are made with `@ianb/dapple`; each one is a figure.
Before writing or changing a figure, or answering a question about how to
draw something, read `node_modules/@ianb/dapple/docs/start.md` whole. Its
index names a topic file for each feature (shapes, text, input, symbols,
regions, sound and the rest): open the topic before using the feature,
rather than guessing from SVG, Canvas or p5 or searching this project. To
create or refresh `dapple.json`, run `npx dapple manifest <figure-dir>`
after editing `figure.ts`. Its `accepts` export declares which inputs the
figure can receive. To see what a figure draws, run
`npx dapple run <figure-dir> --out out` and
read `out/transcript.md` for warnings.
For several snapshots, run `npx dapple sheet out`
and open `out/sheet.png`, then open individual snapshots only for a closer look.
For a still, just open its one image.
`npx dapple --help`
lists the other commands. To put a figure in a page or a React app, read
`node_modules/@ianb/dapple/USING.md`.
For character motion, projected meshes or sprite animation, also read
`node_modules/@ianb/dapple/for-agents/character-animation.md`.
For paper cutouts or animating hand drawings, read
`node_modules/@ianb/dapple/for-agents/hand-drawn-animation.md`.
Use `node node_modules/@ianb/dapple/for-agents/art.mjs frames` for local
cutout and alignment. Claude can use the same launcher with `pose` to
delegate requested image edits to Codex.
