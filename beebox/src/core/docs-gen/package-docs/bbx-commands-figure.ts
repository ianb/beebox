/**
 * The `bbx figure` sections of the bbx command reference (bbx-commands.md):
 * `figure run` and `figure diff`. Split out of bbx-commands.ts to keep
 * each function under the line limit.
 */

import { BOX_PACKAGE_DOCS } from "../shared.js";

/** The `bbx figure run` and `bbx figure diff` sections. */
export function bbxCommandsFigure(): string[] {
  return [
    "## bbx figure run",
    "",
    "Render dapple figures headlessly: a transcript and an image of each snapshot, no browser.",
    "",
    "```",
    "bbx figure run [card...] [--inputs <file>] [--ticks <n>] [--params name=value] [--date <YYYY-MM-DD>] [--out <dir>] [--manifest] [--capture-inputs] [--every <n>] [--scene [first]] [--json]",
    "bbx figure run --at <file> [--out <dir>]",
    "bbx figure run --lib",
    "```",
    "",
    "With no card, every dapple figure in the box outside the trash. `--lib` only type-checks the box's shared code (`src/lib/`) and runs no figure. Output goes to `_tmp/figure-run/…/out/`, which the next run replaces; `--out _tmp/<dir>` (one card) puts it in a new folder and refuses one that exists.",
    "A run captures each `snapshot` (the last image when none ran; an image identical to the capture before it reuses that PNG) and prints each label with its tick and image path, the elapsed time and the render's peak memory.",
    "`--capture-inputs` also captures the first and last images and each input, param change and log line; `--every <n>` (default off) every Nth tick. `--ticks` sets the run's length for a figure with time; without it dapple picks one by the figure's `accepts.time`. Warnings and errors are printed; an error exits non-zero.",
    "It type-checks the entry and its imports first and does not run a figure with a type error. `--scene` writes each capture's drawing as an outline into the transcript (`--scene first`: only the first).",
    "`--at <file>` renders the state a user clicked a point in: the file is in the `render` attribute of the chat's `<user-selection>`, names the card, and holds the seed, params and every input up to the click. It prints one image, `point`, with the point ringed, drawn by the figure's code as it is now. The file is swept after a week.",
    "On that `<user-selection>`: `pos` is the point in the figure's units, then the named drawing under it (after a finger tap it says how far off that may be, so the user may mean something beside it); `host` and `host-pos` are the card it was embedded in (`chat` for a reply) and where; `embed` is that embed's params; `state` is what the figure showed. With no `render`, `state` says why the moment cannot be drawn again: work from the point and the figure's source, and say so if that is not enough.",
    "`inputs.json` beside the entry scripts input; `--inputs <file>` names another. Each run compares the generated fields of `dapple.json` beside the entry (`accepts`, `size`, `images`, `sound`, `summary`) with the figure and warns when they are stale or the file is missing; `--manifest` (one card) rewrites them and keeps the authored fields.",
    "To compare versions, run with `--out _tmp/cmp/<topic>-before` before the edit and `--out _tmp/cmp/<topic>-after` after it,",
    "with the same inputs, params and date, then `bbx figure diff` the two folders. A run stopped for memory reflects the box's state; retrying at once stops again. See",
    `\`${BOX_PACKAGE_DOCS}/card-figure.md\`, "Checking a dapple figure".`,
    "",
    "## bbx figure diff",
    "",
    "`bbx figure diff <before> <after>` compares two `--out` folders snapshot by snapshot, matched by label from each run's `run.json`.",
    "Each pair prints `pixel-identical` or its changed pixels and a folder of views under `_tmp/figure-diff/` (side by side, a highlight of what got darker or lighter, a crop of each change), replaced by the next diff.",
    "A label only one run took, or one on two images in a run, is listed as not compared. It refuses a failed run and exits non-zero when no label matches.",
    "",
  ];
}
