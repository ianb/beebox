/**
 * `bbx engine source-review check | record | verify`: the deterministic
 * halves of the stock `source-review` procedure
 * (plan:source-runs-and-readers, Track G). `check` reads each source's card
 * and logs, picks the ones to look at (`select.ts`) and returns the brief.
 * The agent records an outcome for each; `verify` fails while one has none.
 */

import * as fs from "node:fs/promises";
import { getBoxTimeISO } from "../../../lib/time.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { stringify } from "../../../lib/yaml-package.js";
import { loadSource, type DeclaredSource } from "../../sources/declare.js";
import { loadStore, readChanges, readRuns } from "../../sources/store/core.js";
import { listSourceNames, summarizeSource } from "../../sources/summary.js";
import { loadSourceReviewLatch, saveSourceReviewLatch } from "./latch.js";
import { REVIEWED_DAYS, selectSources, type PastReview, type ReviewItem, type ReviewOutcome, type SourceFacts } from "../select.js";

async function factsOf(source: DeclaredSource, past: PastReview | undefined): Promise<SourceFacts> {
  const { meta } = await loadStore(source.paths.storeDir);
  const stat = await fs.stat(source.paths.card);
  const targetEpisodes = Object.fromEntries(Object.entries(meta.targets).flatMap(([name, state]) => (state.episode === undefined || state.unreportedSince !== undefined ? [] : [[name, state.episode]])));
  return {
    name: source.name,
    status: source.status,
    cardCreated: new Date(stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs).toISOString(),
    episode: meta.episode,
    targetEpisodes,
    runs: await readRuns(source.paths.storeDir),
    changes: (await readChanges(source.paths.storeDir, {})).changes,
    changesKeptMs: source.retention.changes,
    past,
  };
}

const INSTRUCTIONS = `# Source review

These web sources may need a change, or may no longer be wanted. Read
\`box-docs/sources.md\`, then look at each one: its card says why it exists and
who asked; \`bbx source status <Name>\` shows its state and readers;
\`git grep <Name>\` finds the views, tricks and cards that use it.

A reason below is what the logs show, not a verdict. A source that changes
twice a year may be exactly right.

For each source, do one of these, then record it with
\`bbx engine source-review record <Name> <outcome> "<why>"\`:

- \`fixed\`: you changed its settings or recipe and committed. Do this yourself
  when the purpose stays the same: a part whose address moved, a part that is
  gone for good (take it out of the params), \`gone-after: 3\` for records that
  keep leaving and returning, the cause of a repeated warning, a draft that
  works and was never started.
- \`asked\`: you wrote a question card for the person. Slowing or stopping a
  source is theirs to decide: they agreed to it. Say what it is for, what you
  saw, and what you suggest, with "Leave it as it is" as an option. Ask about
  one source at most in this review.
- \`leave\`: it is right as it is. It is not named for this reason again for
  ${String(REVIEWED_DAYS)} days.
- \`later\`: it needs the person, and you already asked about another one. It
  comes back next time.`;

async function brief(boxRoot: string, items: readonly ReviewItem[]): Promise<string> {
  const entries = [];
  for (const { name, reasons } of items) {
    const { fields } = await loadSource(boxRoot, name);
    const summary = await summarizeSource(boxRoot, name);
    entries.push({
      source: name,
      card: summary.cardRel,
      why_it_exists: fields.body ?? "(the card does not say)",
      reasons: reasons.map((r) => `${r.reason}: ${r.detail}`),
      records: summary.counts.active,
      last_read: summary.lastOk ?? "never",
      read_by: summary.readers.length === 0 ? "no schedule" : summary.readers.map((r) => `${r.schedule} (${r.kind}${r.enabled ? "" : ", off"})`),
    });
  }
  return `${INSTRUCTIONS}\n\n## The sources\n\n\`\`\`yaml\n${stringify(entries, { lineWidth: 0 })}\`\`\``;
}

/** Pick the sources, save the list for `verify`, and return the brief; null when nothing needs a look. */
export async function checkSourceReview(boxRoot: string): Promise<string | null> {
  const now = getBoxTimeISO(boxRoot);
  const latch = await loadSourceReviewLatch(boxRoot);
  const facts: SourceFacts[] = [];
  const reviewed: typeof latch.reviewed = {};
  for (const name of await listSourceNames(boxRoot)) {
    const past = latch.reviewed[name];
    if (past !== undefined) reviewed[name] = past;
    try {
      facts.push(await factsOf(await loadSource(boxRoot, name), past));
    } catch (e) {
      // The dashboard's sources row and `bbx validate` report a card or store that does not load.
      console.warn(`source review: ${name} was not looked at (${errorMessage(e)})`);
    }
  }
  const items = selectSources(facts, now);
  await saveSourceReviewLatch(boxRoot, { reviewed, listed: { at: now, sources: Object.fromEntries(items.map((item) => [item.name, item.reasons.map((r) => r.reason)])) } });
  return items.length === 0 ? null : brief(boxRoot, items);
}

/** Record an outcome. False when the last `check` did not list this source. */
export async function recordSourceReview(boxRoot: string, { name, outcome, why }: { name: string; outcome: ReviewOutcome; why: string }): Promise<boolean> {
  const latch = await loadSourceReviewLatch(boxRoot);
  const reasons = latch.listed?.sources[name];
  if (reasons === undefined) return false;
  const settled = { at: getBoxTimeISO(boxRoot), outcome, why };
  const now: PastReview = Object.fromEntries(reasons.map((reason) => [reason, settled]));
  await saveSourceReviewLatch(boxRoot, { ...latch, reviewed: { ...latch.reviewed, [name]: { ...latch.reviewed[name], ...now } } });
  return true;
}

/** The listed sources with no outcome from this review. */
export async function unsettledSources(boxRoot: string): Promise<string[]> {
  const { listed, reviewed } = await loadSourceReviewLatch(boxRoot);
  if (listed === null) return [];
  return Object.entries(listed.sources).filter(([name, reasons]) => reasons.some((reason) => {
    const at = reviewed[name]?.[reason]?.at;
    return at === undefined || at < listed.at;
  })).map(([name]) => name);
}
