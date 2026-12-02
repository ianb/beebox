/**
 * The `bbx figure` sections of the bbx command reference (bbx-commands.md):
 * `figure run` and `figure stills`. Split out of bbx-commands.ts to keep
 * each function under the line limit.
 */

import { BOX_PACKAGE_DOCS } from "../shared.js";

/** The `bbx figure run` and `bbx figure stills` sections. */
export function bbxCommandsFigure(): string[] {
  return [
    "## bbx figure run",
    "",
    "Render canvas-loop figures headlessly: a transcript and an image of each snapshot frame, no browser.",
    "",
    "```",
    "bbx figure run [card...] [--events <file>] [--frames <n>] [--params name=value] [--date <YYYY-MM-DD>] [--out <dir>] [--input-frames] [--every <n>] [--scene [first]] [--json]",
    "bbx figure run --lib",
    "```",
    "",
    "With no card, every canvas-loop figure in the box outside the trash. `--lib` only type-checks the box's shared code (`src/lib/`) and runs no figure. Output goes to `_tmp/figure-run/…/out/`, which the next run replaces; `--out _tmp/<dir>` (one card) puts it in a new folder and refuses one that exists.",
    "A run captures each frame with a `snapshot` (the last frame when none ran; a frame identical to the capture before it reuses that PNG) and prints each label with its image path, the elapsed time and the render's peak memory.",
    "`--input-frames` also captures frame 0, the last frame and each input frame; `--every <n>` (default off) every Nth. Warnings and errors are printed; an error exits non-zero.",
    "It type-checks the entry and its imports first and does not run a sketch with a type error. `--scene` writes each captured frame's drawing as an outline into the transcript (`--scene first`: only the first).",
    "An `<entry stem>-events.json` beside the entry scripts input. To compare versions, run with `--out _tmp/cmp/<topic>-before` before the edit and `--out _tmp/cmp/<topic>-after` after it,",
    "with the same events, params and date, then `bbx figure diff` the two folders. A run stopped for memory reflects the box's state; retrying at once stops again. See",
    `\`${BOX_PACKAGE_DOCS}/card-figure.md\`, "Checking a canvas-loop figure".`,
    "",
    "## bbx figure diff",
    "",
    "`bbx figure diff <before> <after>` compares two `--out` folders snapshot by snapshot, matched by label from each run's `run.json`.",
    "Each pair prints `pixel-identical` or its changed pixels and a folder of views under `_tmp/figure-diff/` (side by side, a highlight of what got darker or lighter, a crop of each change), replaced by the next diff.",
    "A label only one run took, or one on two images in a run, is listed as not compared. It refuses a failed run and exits non-zero when no label matches.",
    "",
    "## bbx figure stills",
    "",
    "Build the images of a canvas-loop figure's stills: the parts its `stills` export declares as never moving.",
    "",
    "```",
    "bbx figure stills <card> [--check] [--timeout <ms>]",
    "```",
    "",
    "Type-checks and compiles the entry as `bbx figure run` does, draws each declared still and writes its WebP tiles, level by level, under `_tmp/figure-stills/<fingerprint>/<still>/`; the browser then shows the tiles in view under the canvas.",
    "It prints one line per still (texels, levels, tiles, bytes, time; or `live only` with the reason, for a still that leaves a pixel transparent) and the build's time and peak memory. With no edit since the last build it prints `already built` and builds nothing.",
    "The fingerprint is of the exact bytes of the entry and every file it imports: after any edit the figure draws its stills live until this command runs again. `bbx figure run` always draws them live.",
    "`--check` builds nothing: it prints the fingerprint and, per still, `built`, `live only` or `not built`, and exits non-zero unless the set is built and whole. `--timeout <ms>` stops a build (default 1800000, 30 minutes).",
    "A large still takes minutes on the server (a map's four seasons, about 25): start it in the background and check its output, rather than wait on it.",
    "`_tmp/figure-stills/` is a cache: housekeeping removes a set a week after its build or last use, and the figure then draws live until the next build. See",
    `\`${BOX_PACKAGE_DOCS}/canvas-loop-stills.md\`.`,
    "",
  ];
}
