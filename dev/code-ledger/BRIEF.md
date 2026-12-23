# Survey brief

You are accounting for one slice of the code: what each file does, what it is
for, and whether it could go. The boxholder wants the codebase smaller and will
choose removals from what you write. Read-only: change nothing except your own
output file. Commit nothing.

## Inputs

- Your packet: `node --import tsx bin/code-ledger.ts packet <slice>` (run from
  the repository root; save it in your scratch directory). For each file:
  lines, how entry points reach it, who imports it, what names it by path,
  exports only tests use, first and last change. "Reached by NOTHING" is a
  lead, not proof.
- `dev/code-ledger/features.json`: the features. Use these ids. Do not edit it.
- `dev/code-ledger/usage.json`: for each command, request, and card type, how
  often real boxes used it (`server`: 8 boxes, 15 days of requests, two months
  of agent commands; `local`: 2 boxes). `null` means no log can say. Zero is a
  reason to look harder, and to say so in `why`; it is not proof of `dead`.
- Issues and history when a file looks old: `issues/`, `beebox/docs/plans/`,
  `beebox/docs/implemented-plans/`, `git log --follow <file>`.

## Output

`dev/code-ledger/slices/<slice>.jsonl`: one JSON object per line, one line for
every file in the packet. Write it in batches as you go, so nothing is lost.

    {"path":"beebox/src/a.ts","does":"…","features":["todos"],"verdict":"keep"}

Fields: `path`; `does` (one sentence, 15 to 400 characters, what it does and for
whom, not its name restated); `features`; `verdict`; and when they apply `into`,
`saves`, `category`, `why`, `evidence`, `callers`, `unsure`, `cuts`. No others.

**Read the body of every file.** Code that is reachable but bloated cannot be
seen from exports and callers. Skim plain files; slow down on large ones.

### Features

List every feature that would break or lose code if this file went. Not every
feature that happens to run it. A platform feature (`kind: platform`) is right
for machinery used by many; do not then add its users. If one feature is the
only user, name that feature instead of a platform one. If none fits, use the
closest and propose a new one in your report.

### Verdicts

| Verdict | Use when |
|---|---|
| `keep` | It does a needed job at about the right size. Most files. |
| `delete` | Nothing live needs it. You can show that. |
| `merge` | Another file does the same job. `into` names it; `saves` is your honest estimate of net lines removed, after the survivor grows. |
| `ask` | It works, and whether it should stay is the boxholder's choice. |

Every verdict but `keep` needs `category`, `why` and `evidence`:

- `duplicate`: same job as something else.
- `dead`: no live entry point, a flag nothing sets, a finished migration, or a
  shim for a past format.
- `guard`: handles a state that cannot occur. Show it at the runtime boundary.
  A type alone is not proof.
- `hedge` (ask): possible, but unlikely and cheap to suffer.
- `verbose`: the same behavior fits in much less code. Give `saves`.
- `settled` (ask): one of several options from an exploration (providers,
  voices, models, themes, modes, settings) that seems to have ended. The
  boxholder names voice as the main example. Say what the other options are and
  which looks like the one in use. Mark it even when it is reachable.
- `relevance` (ask): works, but a person may not want the feature at all. Also
  temporary diagnostics and probes that were meant to be removed.

For part of a file, keep the file and use `cuts`: `lines` `[first, last]` plus
the same fields. For `dead` code and past-format shims, record a cut of any size.
For the other categories skip cuts under about 15 lines, unless the same thing
repeats across files. If you would mention it in your report as a leftover, it
belongs in a row.

Do not propose a deletion because code is small, old, ugly, or untested. Do not
invent work. A slice with few cuts is a fine result. A wrong deletion costs more
than a missed one.

**Migrations and past formats.** Every box known to the boxholder (8 in
production, 2 local) has recorded every migration that still has code in
`beebox/src/scripts/migrate/`, up to `retire-browser-task-2026-12`. So a
migration, and any code that reads a format one of them replaced, is `ask`,
category `dead`: other installs may exist, and the boxholder decides when to
stop supporting them. Give the migration's name in `why`. This does not cover a
shim whose old format no migration converted; say which in `why`.

**Settings in use** (production, 2026-12-23), for `settled`: live dictation
`voxtral` (6 boxes), `deepgram` (2). High-quality transcription `mai-diarized`
(1), `voxtral-diarized` (2), `whisper-llm` (1); the rest use the default. Speech
output `gemini` (2), the rest the default `openai`. Agent engines: Claude for
nearly all messages, Codex in 3 boxes, Pi none. Anything else is unselected.

**Either-or options.** When two implementations of one job are both selectable
and only one should survive, mark both `ask`/`settled`, and start each `why`
with `Alternative to <path or feature>:` so their lines are never added together.
A question about a whole feature goes on each of its files with the same `why`.
`callers` and `unsure` belong to the row, not to a cut.
A cut needs its own `verdict`, `category`, `why` and `evidence`, and only a `keep`
row may hold cuts; on any other row, describe the extra dead lines in `why`.

### Evidence

Machine-checked at the recorded commit. Two forms:

- `{"at":"beebox/src/x.ts:12","quote":"exact text"}`: the text is at that line.
- `{"search":"fixedString","in":["beebox","bin"],"hits":["every/file.ts"]}`:
  every file that holds the string under those paths. An empty `hits` is how
  you show that nothing uses something. Pick a string specific enough to list.

Before `delete`, search the whole repository, not only `beebox/`. Callers that
imports do not show: deploy scripts and unit files, `package.json`, hooks,
skills in `.claude/`, `schedules/`, the iOS app (`ios-app/`), the Mac app, the
Chrome extension (`beebox-clerk/`), registries, code in a box that imports
`beebox/cards`, `beebox/schema` or `beebox/view-widgets`, and guidance text that
tells an agent to run a command. Evidence searches may leave out docs
(`"in":["beebox/src","beebox/test","bin"]`), but look at the docs hits yourself. Put non-import callers in `callers`. Never mark
a public export `delete`; use `ask`.

Before `duplicate`, read
`beebox/docs/implemented-plans/dup-sweep-backend-final.md`,
`dup-sweep-backend-remaining.md`, `ui-primitives-dedup.md` and
`frontend-visual-near-duplicates.md`: some look-alikes are separate on purpose.

## Finish

For CLI entry and dispatch code use the feature `cli-core`.

Your transcript is checked afterwards for how much of each file you displayed.
Print files in groups small enough that no output is cut off.

A commit check refuses the product's old name, in any spelling. Write "the old
product name", and quote a part of the line that leaves it out.

Run `node --import tsx bin/code-ledger.ts check <slice>` until it prints
nothing. Fix the row, never loosen the evidence to fit.

Then report, in under 500 words: the largest candidate cuts; jobs that seem to
be done twice, in this slice or outside it; families of options (settings,
providers, variants) and which look settled; what only production usage or
logging could answer, and what log event would answer it; proposed features;
anything in this brief that was unclear.

No private content. American spelling.
