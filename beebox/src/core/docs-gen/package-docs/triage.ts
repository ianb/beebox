/**
 * The static triage-pipeline reference doc for agents.
 *
 * Documents the intake → triage → handle pipeline that sorts inbox items into
 * category buckets: how it differs from the reactor's job path, the confidence
 * levels the triage agent assigns, and the `TRIAGE_ITEMS` contract a
 * category's handler procedure reads. This is the
 * box-side home for what used to live only in `docs/triage.md`
 * (a repo plan boxes never receive).
 */

export function generateTriageGuide(): string {
  return `# The triage pipeline (intake → triage → handle)

Three stages sort items that land in \`_content/inbox/\` into per-category buckets.
Each stage is its own command, run directly:

- \`bbx intake\` — prepares raw items in \`_content/inbox/intake/\` (transcription, OCR,
  filename normalization) and advances them to \`_content/inbox/staged/\`.
- \`bbx triage\` — the triage agent reads each staged item and assigns it a
  category and a confidence level, moving it to \`_content/inbox/triaged/<category>/\`.
- \`bbx handle\` — runs each category's handler procedure over its bucket.

A category is a landmark whose \`destinations\` list carries a \`for: [triage]\`
entry; that entry names the handler \`procedure\` for the bucket.

## Jobs are a separate path

Two sorting mechanisms process items that land in \`_content/inbox/\`. Don't confuse a **job** (a card in \`_bookkeeping/jobs/\` that tells the reactor to do a unit of work) with a **triaged item** (an inbox item routed to a category to await its handler) — they're different things that happen to share the word "intake":

- **Jobs → reactor** — the primary routing path: the wakeup cycle and the connectors create job cards in \`_bookkeeping/jobs/\`, and the reactor processes them one cycle per wakeup.
  An intake job can also hold phone captures that arrived with no words (refs under \`_content/captures/\`). They are filed by the landmark \`destinations\` directly; they never enter the intake → triage → handle buckets.
  When \`routineMail\` in \`_config/box.json\` is \`"small"\` (the box's small model) or \`"jev"\` (needs the OpenRouter key), the wakeup first files mail that only needs a place into its landmark's folder, one commit each with \`Phase: routine-mail\` and the reason. An intake job then holds the rest. When the person says such a mail is in the wrong place, move it with \`bbx mv\` and add their rule to the intake guide.
- **The intake → triage → handle pipeline** — runs when invoked directly (\`bbx intake\` / \`bbx triage\` / \`bbx handle\`), moving items through \`_content/inbox/intake/\` → \`staged/\` → \`triaged/<category>/\`.

## Confidence levels

The triage agent assigns exactly one of three levels to each item (never a
numeric score, and never a "wrong"/"unknown" level):

- \`confident\` — the rules clearly say this item belongs in the chosen category.
  Routed to the bucket, no further review.
- \`probable\` — the rules likely fit, but it's a judgment call worth flagging.
  Routed to the bucket, and a \`.probable.txt\` marker is dropped alongside it so
  the boxholder can spot-check.
- \`guess\` — not enough signal to commit. The item's category is left null; it
  goes to \`_content/inbox/triaged/_unsure/\` paired with a question card, and the
  pipeline does not advance it until the boxholder answers.

## Writing a handler procedure

\`bbx handle\` invokes a category's handler procedure once per bucket, passing the
bucket's items through the **\`TRIAGE_ITEMS\` environment variable** — one
box-relative path per line. It's set in the process env and forwarded into the
procedure's shell steps, so a handler reads its work from there rather than
scanning a directory:

\`\`\`sh
# In a shell step of the handler procedure:
printf '%s\\n' "$TRIAGE_ITEMS" | while IFS= read -r item; do
  process "$item"
done
\`\`\`

Split on newlines and quote \`"$item"\` — paths may contain spaces. When the
handler finishes, it moves each item out of the bucket (\`bbx mv\` to its
destination, or \`bbx rm\` to trash); the bucket is empty when done.

\`bbx handle\` reports its worst bucket: exit 1 if a handler procedure failed,
exit 3 if one finished its work but its review reached no verdict (one
\`Inconclusive: handle <category> — …\` line on stderr), exit 0 only when
everything that ran was judged.
`;
}
