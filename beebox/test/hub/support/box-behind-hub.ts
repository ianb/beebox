/**
 * A real box process behind a real hub, each with its own home, as on a unit
 * host: the box runs as its own user, and the hub reads nothing a box owns
 * except its published metadata.
 *
 * One OS user runs both here, so file modes cannot keep them apart. The hub is
 * given a view of the box root that holds `.beebox/` alone: a hub that reads or
 * writes `_config/box.json` itself misses the real file, and the test sees it.
 *
 * `enableHubMetaReads` is process-wide and cannot be undone, so a test file that
 * uses this helper holds no test of the direct-read mode.
 */

import { spawn } from "node:child_process";
import type http from "node:http";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eventually } from "@ianbicking/tap-check/check";
import { enableHubMetaReads, writeHubMeta } from "../../../src/core/hub-meta.js";
import { fetchEndpoint } from "../../../src/hub/endpoint-fetch.js";
import { staticEndpointProvider } from "../../../src/hub/endpoints.js";
import { createHubServer } from "../../../src/hub/server/core.js";
import { invariant } from "../../../src/shared/invariant.js";
import { makeTmpBox, type TmpBox } from "../../helpers/test-helpers.js";
import { TEST_FRONTEND_PATH } from "../../helpers/test-server.js";

const CHILD = join(import.meta.dirname, "../../helpers/socket-serve-child.ts");
/** The slug `socket-serve-child.ts` serves its box under. */
const SLUG = "fixture";
const HUB_SECRET = "hub-secret-for-the-split-host";

export interface BoxBehindHub {
  slug: string;
  box: TmpBox;
  /** The box process's `HOME`. */
  boxHome: string;
  hubUrl: string;
  stop: () => Promise<void>;
}

/** The hub half reads its account store from this process's `BBX_AUTH_FILE`; set it first. */
export async function startBoxBehindHub(options: { ownerEmail: string }): Promise<BoxBehindHub> {
  const box = await makeTmpBox({ git: true });
  const dir = await mkdtemp(join(tmpdir(), "bbx-split-"));
  const boxHome = join(dir, "box-home");
  const hubView = join(dir, "hub-view");
  await mkdir(boxHome);
  await mkdir(hubView);
  writeHubMeta(box.root, () => new Date());
  await symlink(join(box.root, ".beebox"), join(hubView, ".beebox"));

  const socketPath = join(dir, "box.sock");
  const child = spawn(process.execPath, ["--import", "tsx", CHILD, box.root, socketPath], {
    cwd: join(import.meta.dirname, "../../.."),
    stdio: ["ignore", "pipe", "pipe"],
    // Named values only: no BBX_AUTH_FILE, as `hub/box-env-file.ts` leaves it out.
    env: {
      PATH: process.env.PATH,
      TMPDIR: process.env.TMPDIR,
      HOME: boxHome,
      BBX_HUB_SECRET: HUB_SECRET,
      BBX_OWNER_EMAIL: options.ownerEmail,
      GIT_AUTHOR_NAME: "Box", GIT_AUTHOR_EMAIL: "box@example.com",
      GIT_COMMITTER_NAME: "Box", GIT_COMMITTER_EMAIL: "box@example.com",
    },
  });
  // Drained, so a full pipe never blocks the box.
  child.stdout.resume();
  child.stderr.resume();
  const exited = new Promise<void>((resolve) => { child.once("exit", () => { resolve(); }); });

  const endpoint = { slug: SLUG, origin: "http://localhost", socketPath };
  await eventually(
    () => fetchEndpoint(endpoint, { path: "/api/build-info", timeoutMs: 5_000 }).then((answer) => answer.status === 200, () => false),
    { label: "the box answers on its socket", timeoutMs: 120_000, intervalMs: 100 },
  );

  enableHubMetaReads();
  const hub: http.Server = await createHubServer({
    endpoints: staticEndpointProvider([endpoint]),
    getHealth: () => ({ status: "ok", boxes: [] }),
    hubSecret: HUB_SECRET,
    boxes: [{ slug: SLUG, boxRoot: hubView }],
    baseUrl: "http://127.0.0.1",
    frontendPath: TEST_FRONTEND_PATH,
  });
  await new Promise<void>((resolve) => hub.listen(0, "127.0.0.1", resolve));
  const address = hub.address();
  invariant(address !== null && typeof address === "object", "the hub listens on TCP");

  return {
    slug: SLUG,
    box,
    boxHome,
    hubUrl: `http://127.0.0.1:${String(address.port)}`,
    stop: async () => {
      hub.closeAllConnections();
      await new Promise<void>((resolve) => hub.close(() => { resolve(); }));
      child.kill("SIGTERM");
      const forced = setTimeout(() => child.kill("SIGKILL"), 10_000);
      await exited;
      clearTimeout(forced);
      await box.cleanup();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
