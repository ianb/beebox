# Triage

**Status:** current operational guide. The earlier design exploration, including
superseded artifact shapes and unbuilt proposals, is preserved as
[triage design history](reports/triage-design-2026-09-13.md).

The intake → triage → handle pipeline sorts items arriving in
`_content/inbox/`. Each stage is observable in the filesystem and can be run
independently.

## Pipeline

1. `bbx intake` prepares top-level inbox items, including filename
   normalization, then moves ready items through `_content/inbox/intake/` to
   `_content/inbox/staged/`.
2. `bbx triage` classifies each staged item from the box's triage destinations
   and moves it into `_content/inbox/triaged/<category>/`.
3. `bbx handle` runs each category's procedure over that category's bucket. The
   procedure decides the item's final location or action.

These commands are not automatically chained by wakeup. Run the stage required
for the work at hand; an item left between stages remains available to the next
run.

Phone captures that arrive with no words do not use this pipeline. They wait
in `_content/captures/` and join the box's intake job, where the reactor's
agent files them by the same landmark `destinations`
([mobile contract](mobile-contract.md), quick capture; `src/core/quick-capture/filing.ts`).

## Routine mail

Mail from Gmail does not use this pipeline. It waits in `_content/inbox/email/`,
and each `bbx wakeup` puts what waits in an intake job for the reactor's agent.

`routineMail` in `_config/box.json` lets a small judge take the easy mail first:

| Value | Judge |
|---|---|
| absent | none; the intake agent takes all mail |
| `"small"` | the box's small model, on the box's own login |
| `"jev"` | Jev, with the box's OpenRouter key; with no key the wakeup log says so and the agent takes all mail |

The small model gets no tools on Claude; on Codex it can read files and change none.
The step runs before the intake jobs are made. One call reads one
mail, the triage destinations and the guides for intake jobs. When the mail clearly
belongs to one destination, needs nothing more and is not personal, Bee Box moves it
into that landmark's folder itself, in a commit with the trailer
`Phase: routine-mail` and the reason. A destination's `todo-question` counts as
"needs more" when its answer is yes.

All other mail stays for the intake agent: also mail with an attachment, mail over
24,000 characters, a destination with a `procedure`, a thread that a job already
holds, mail that another document links to, mail judged before the filing rules
changed, and any mail whose call, move or commit failed. The step asks no question and
deletes nothing.

To undo a filing, move the mail with `bbx mv` or revert its commit, and put a rule in
the intake guide so that the next one goes right.

## Define a category

A triage category is a landmark card whose `destinations` frontmatter contains
an entry with `for: [triage]`. That entry supplies the category rules and its
handler procedure. Triage discovers these landmark entries across the box; it
does not use a separate central registry.

```yaml
destinations:
  - for: [triage]
    rules: Receipts and purchase confirmations.
    procedure:
      ref: /_config/procedures/file-receipts.procedure.card
```

The holding-bucket category name is derived from the landmark directory's last
path segment, sanitized to safe filename characters. The box root uses `root`;
later collisions gain a parent-directory prefix. It is not derived from the
destination's card type. The older `<triage-destination>` and `<navigation>`
XML shapes are not current.

## Confidence and review

The triage agent assigns exactly one confidence level:

- `confident` routes the item to its category bucket with no review marker.
- `probable` routes the item to the bucket and writes a `.probable.txt` marker
  beside it for spot-checking.
- `guess` leaves the category unset, moves the item to
  `_content/inbox/triaged/_unsure/`, and creates a question card. The question
  carries both the immediate placement directive and, when known, the durable
  learning proposal.

There is no numeric confidence score and no `wrong` level. Question batching,
a generated decision tree, and automatic updates to category rules are not
implemented.

## Handler contract

`bbx handle` invokes a category's procedure once for its bucket and puts the
box-relative item paths in the `TRIAGE_ITEMS` environment variable, one path
per line. The variable is forwarded into the procedure's shell steps. A shell
step reads it line by line and quotes `"$item"`, because paths can contain
spaces:

```sh
printf '%s\n' "$TRIAGE_ITEMS" | while IFS= read -r item; do
  process "$item"
done
```

A bucket item whose name contains a newline fails that bucket's handling.

A handler moves or removes every item it successfully finishes. Leaving an item
in the bucket keeps it visible for a later run.

The command reports its worst bucket outcome:

- exit `1` when a handler procedure fails;
- exit `3` when work completed but review reached no verdict, with an
  `Inconclusive: handle <category> — …` line on stderr;
- exit `0` only when every bucket that ran was judged.

## Implementation owners

- `src/core/commands/intake/run.ts` — intake paths and advancement
- `src/core/triage/run/core.ts` and `src/core/triage/run/routing.ts` — category
  discovery, classification, routing, markers, and guess questions
- `src/core/triage/routine/` and `src/cli/commands/wakeup/routine-mail.ts` — routine mail
- `src/core/handle.ts` — handler invocation and exit semantics
- `src/core/docs-gen/package-docs/triage.ts` — the corresponding guide shipped to box agents

## Jev and decision replay

`bbx triage --engine jev` opts into prepared evidence, policy-driven judgment,
bounded research and Git-backed receipts. The default remains the agent engine.
Use the [instruction and replay guide](box/triage-instructions.md) for CLI trials,
rule repair, correction provenance and retained evidence.

Preparation sizes the complete serialized Jev request against the current
instruction snapshot, including rules, evidence metadata and JSON escaping. For
a trial snapshot, use `triage prepare <source-ref> --instructions <snapshot.json>`
and pass the same snapshot to `triage judge`. Larger replacement instructions
can require preparation again; judge refuses an oversized request before making
a call. Whole-part exclusions remain explicit in evidence.

Scan preparation prioritizes structured PDF cards, retains each attachment's
digest even when its text is redundant, and treats referenced internal Docling
sidecars as provenance rather than unreadable document parts. New PDF page and
figure assets use WebP; existing AVIF assets remain supported. Vision transport
passes WebP through and converts AVIF to a supported image format without changing
the original files. When an analyzed PDF card has readable structured text retained
in the request, its generated full-page renders use that representation without
additional vision calls. Their refs and digests remain in the evidence. If the
structured text is empty, unavailable, or excluded by the budget, preparation
reads those pages through vision instead. Figure images remain separate visual
evidence. Large scans can still be partial when required descriptions do not fit.
This policy favors the structured text over page-only details such as stamps or
signatures that extraction did not preserve.
