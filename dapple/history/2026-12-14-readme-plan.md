# README drafting notes

> Historical plan archived on 14 December 2026. Some names and instructions are obsolete.

Archived drafting comments from the repository README.

README SKETCH (2026-12-09). Each section opens with a comment: what the reader
knows on arriving at it, and what the section must leave them knowing. The
prose under each comment is a first pass. The old README's reference material
(run flags, events file, capture policy, React props, development commands)
moved word for word to USING.md; nothing was dropped.

Reader: someone who landed on github.com/ianb/dapple, or an agent pointed at
this repository. Keep it short: every section earns the next one, and detail
lives behind a link.

KNOWS: only that this is a library (the repo page says so).
LEAVE THEM KNOWING: it is a drawing library for AI agents, for interactive
pieces (educational interactives, toys, maps) as much as for images; it is
made by agents too; there is a gallery to look at right now. One screen, no
jargon. Name: "Dapple" in prose, `dapple` in code and paths.

KNOWS: what it is; agents made it, for agents.
LEAVE THEM KNOWING: two goals. (1) An agent can check what it drew, but it is
hard; Dapple makes it easy and deterministic and gives it the tools of an
effective authoring loop. (2) Agents' drawings tend to look digital; Dapple
gives them brushes, techniques and helpers to draw in other styles. Name the
Elm Architecture here, with a link, as the reason runs are reproducible.

KNOWS: what problem it solves.
LEAVE THEM KNOWING: the shape of a sketch: three functions, model in,
image out; time and randomness are passed in. A small, real, working
sketch (this is the front page's sample, built and run by the site build) and
its image. Don't explain every term; link to docs/start.md for that.

KNOWS: what a sketch is.
LEAVE THEM KNOWING: the range, each item tied to something they can look at
(a gallery piece) and a doc to read. Short list; the gallery and docs carry
the detail. CHECK each link target before publishing.

KNOWS: what it is, why, what a sketch is, what it can do.
LEAVE THEM KNOWING: exactly how to get it running, written so any coding
agent (Claude Code, Codex, others) can follow it with no other context:
get the code, check the GPU, read the docs in order, render something, and
use it from another project. Be honest: not on npm yet. Tested by a fresh
agent following only this README (2026-12-09).

KNOWS: how to run a sketch headless.
LEAVE THEM KNOWING: the same sketch runs in a browser; two ways in (a React
component, or mountSketch for anything else); one line each, then USING.md.

KNOWS: enough to use it.
LEAVE THEM KNOWING: what to expect, honestly. The API changes often, and
agents cope with that because of strict types. Head-to-head tests have not
shown a clear advantage over established libraries. If they want something
mature that models already know, PixiJS.

KNOWS: everything above.
LEAVE THEM KNOWING: where each kind of detail lives. A plain map.
