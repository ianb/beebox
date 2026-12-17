/**
 * `bbx source tell`: the repair agent tells the person how a failure ended.
 * The notice goes through the source's own sender, and the failures an agent
 * was woken for count as answered, so the person does not hear again a day
 * later. See plan:source-runs-and-readers (Track F).
 */

import * as path from "node:path";
import { writeFileAtomic } from "../../../lib/atomic-write.js";
import { withFileLock } from "../../../lib/file-lock.js";
import { loadSource } from "../declare.js";
import type { Episode, StoreMeta } from "../state.js";
import { loadStore, STORE_FILES } from "../store/core.js";
import type { SendNotice } from "./deliver.js";

export interface TellInput {
  name: string;
  title: string;
  body: string;
  /** Answers this target's failure only; every one an agent was woken for when absent. */
  target?: string | undefined;
  now: string;
  send: SendNotice;
}

/** An episode an agent was woken for and nobody answered. One that opened while the agent worked has no `repairAt`. */
function answered(episode: Episode, now: string): Episode {
  return episode.repairAt === undefined || episode.notifiedAt !== undefined ? episode : { ...episode, notifiedAt: now };
}

function withAnswers(meta: StoreMeta, { target, now }: { target: string | undefined; now: string }): StoreMeta {
  const targets = Object.fromEntries(Object.entries(meta.targets).map(([name, state]) => [
    name,
    state.episode === undefined || (target !== undefined && target !== name) ? state : { ...state, episode: answered(state.episode, now) },
  ]));
  return { ...meta, targets, ...(meta.episode === undefined || target !== undefined ? {} : { episode: answered(meta.episode, now) }) };
}

/** A run of the source can take minutes; it writes the same state file. */
const RUN_WAIT_MS = 120_000;

/** Resolves to whether the notice reached the person. Nothing is marked when it did not. */
export async function tellPerson(boxRoot: string, { name, title, body, target, now, send }: TellInput): Promise<boolean> {
  const source = await loadSource(boxRoot, name);
  const { storeDir } = source.paths;
  const tag = target === undefined ? `source:${name}` : `source:${name}:${target}`;
  return withFileLock({ lockPath: path.join(storeDir, "run"), metadata: { source: name }, waitMs: RUN_WAIT_MS }, async () => {
    if (!(await send({ title, body, tag, cardRel: source.paths.cardRel }))) return false;
    const { meta } = await loadStore(storeDir);
    await writeFileAtomic(path.join(storeDir, STORE_FILES.state), { content: `${JSON.stringify(withAnswers(meta, { target, now }), null, 2)}\n` });
    return true;
  });
}
