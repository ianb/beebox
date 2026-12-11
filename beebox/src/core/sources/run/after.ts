/**
 * After a run is stored: the responses due for failing episodes, and the
 * card changes a result asks for (a finished or vanished source stops being
 * scheduled). Everything written to git goes in one commit. See
 * plan:web-data-sources (Tracks C and E).
 */

import * as path from "node:path";
import { writeFileAtomic } from "../../../lib/atomic-write.js";
import { stageAndCommitPaths } from "../../../lib/git/core/operations.js";
import type { DeclaredSource } from "../declare.js";
import { setSourceStatus } from "../lifecycle.js";
import { respond, type Responded, type SendNotice } from "../respond/deliver.js";
import { sessionState } from "../respond/session.js";
import { isFailure, type RunResult } from "../result.js";
import type { StoreMeta } from "../state.js";
import { STORE_FILES } from "../store/core.js";

export interface AfterRunInput {
  source: DeclaredSource;
  result: RunResult;
  meta: StoreMeta;
  now: string;
  send: SendNotice;
}

export interface AfterRun {
  meta: StoreMeta;
  /** Titles of notices that reached no channel. */
  undelivered: string[];
}

export async function afterRun(boxRoot: string, { source, result, meta, now, send }: AfterRunInput): Promise<AfterRun> {
  const { name } = source;
  const session = await sessionState(boxRoot, { name, session: source.fields.session, now, lastOk: meta.lastOk });
  // A source still being built answers to its builder: no notice, no repair wake. Its episodes stay due for when it starts.
  const responded: Responded = source.status === "building" ? { meta, written: [], undelivered: [] } : await respond(boxRoot, { source, meta, now, send, sessionNoticed: session.noticed });
  if (responded.meta !== meta) {
    await writeFileAtomic(path.join(source.paths.storeDir, STORE_FILES.state), { content: `${JSON.stringify(responded.meta, null, 2)}\n` });
  }
  const paths = [...responded.written];
  let message = `Source ${name}: repair requested`;
  if (responded.gone !== undefined) {
    paths.push(...(await setSourceStatus(boxRoot, { name, status: "gone", reason: responded.gone.reason, watches: false })));
    message = `Source ${name}: gone`;
  } else if (!isFailure(result) && result.finished !== undefined) {
    paths.push(...(await setSourceStatus(boxRoot, { name, status: "finished", reason: result.finished.reason, watches: false })));
    message = `Source ${name}: finished`;
  }
  if (paths.length > 0) await stageAndCommitPaths(boxRoot, { paths, message, trailers: { "Created-By": "bbx source run" } });
  return { meta: responded.meta, undelivered: responded.undelivered };
}
