// # A source end to end through the scheduler (the plan's first milestone)
//
// A box-written recipe (a trick that calls `defineSource` from
// `beebox/sources`) reads postings for three companies from a local server.
// A source card and its schedule run it; a second schedule is a watch that
// notifies about new design roles. Everything runs through `bbx tick`, as it
// does in a box. See plan:web-data-sources ("First milestone").

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs/promises";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import { runSourceCreate, runSourceStart } from "../../../../src/cli/commands/source/create.js";
import { runSourceTest } from "../../../../src/cli/commands/source/test.js";
import { runTick } from "../../../../src/cli/commands/tick.js";
import { sourcePaths } from "../../../../src/core/sources/paths.js";
import { loadStore, readRuns } from "../../../../src/core/sources/store/core.js";
import { notificationLogPath } from "../../../../src/core/notification/log.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { POSTING_SCHEMA, writeRecordSchema } from "../../../helpers/source-fixtures.js";

process.env.BBX_ENGINE_AVAILABILITY_FILE = "/nonexistent/engine-availability.json";

const RECIPE = `// Postings for a list of companies, one JSON document each.
import { defineSource, type SourceRecord, type RunFailure } from "beebox/sources";
import { z } from "beebox/schema";

defineSource({
  schema: "posting",
  returns: "full-set",
  params: z.object({ base: z.string(), companies: z.array(z.string()) }),
  async run(ctx) {
    const records: SourceRecord[] = [];
    const targets: Record<string, "ok" | RunFailure> = {};
    for (const company of ctx.params.companies) {
      const res = await ctx.fetch(\`\${ctx.params.base}/\${company}.json\`);
      if (!res.ok) {
        targets[company] = res.failure;
        continue;
      }
      targets[company] = "ok";
      for (const p of res.json() as Array<{ id: string; title: string }>) {
        records.push({ id: \`\${company}:\${p.id}\`, target: company, data: { title: p.title, company } });
      }
    }
    return ctx.ok(records, { coverage: { targets } });
  },
});
`;

// The watch: one notification per new posting whose title contains "design".
// It fails while `_tmp/fail` exists, to show a failed delivery is retried.
const WATCH = `---
cron: "0 0 1 1 *"
runs: >-
  bbx source watch jobs --kind added --match title=design --each --or-skip --
  sh -c 'test ! -e _tmp/fail && bbx notify "New design role: $BBX_RECORD_TITLE ($BBX_RECORD_COMPANY)" --target chat:new'
---
`;

type Postings = Record<string, Array<{ id: string; title: string }> | number>;

/** A server answering `/<company>.json` from `postings`; a number is an HTTP status to fail with. */
async function postingsServer(t: Test, postings: Postings): Promise<string> {
  const server = http.createServer((req, res) => {
    const company = /^\/([\w-]+)\.json$/.exec(req.url ?? "")?.[1];
    const entry = company === undefined ? 404 : (postings[company] ?? 404);
    if (typeof entry === "number") {
      res.writeHead(entry).end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(entry));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.teardown(() => { server.close(); });
  // eslint-disable-next-line no-restricted-syntax -- a listening TCP server's address is an AddressInfo, never a pipe name
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function tick(box: TmpBox, script: string): Promise<{ status: string | undefined; note: string | undefined }> {
  const result = await runTick(box.root, { quiet: true, script, force: true });
  const ran = result.scripts[0];
  return { status: ran?.status, note: ran?.error ?? ran?.reason };
}

/** Titles of the notifications sent so far. */
async function notices(box: TmpBox): Promise<string[]> {
  const text = await fs.readFile(notificationLogPath(box.root), "utf8").catch(() => "");
  const titles: string[] = [];
  for (const line of text.split("\n")) {
    if (line === "") continue;
    const entry: unknown = JSON.parse(line);
    if (typeof entry === "object" && entry !== null && "title" in entry && typeof entry.title === "string") titles.push(entry.title);
  }
  return titles;
}

void test("three polls give zero, one and zero notices; a failed watch delivers on its next run; a failed company loses nothing", async (t) => {
  const box = await makeTmpBox({ deps: true });
  t.teardown(() => box.cleanup());
  const postings: Postings = {
    acme: [{ id: "1", title: "Product Designer" }, { id: "2", title: "Engineer" }],
    globex: [{ id: "1", title: "Accountant" }],
    initech: [],
  };
  const base = await postingsServer(t, postings);

  await fs.writeFile(path.join(box.root, "_config", "box.json"), JSON.stringify({ fakeNotifications: true }));
  await writeRecordSchema(box.root, { name: "posting", schema: POSTING_SCHEMA });
  const trickDir = path.join(box.root, "src", "tricks", "scripts", "jobs");
  await fs.mkdir(trickDir, { recursive: true });
  await fs.writeFile(path.join(trickDir, "index.ts"), RECIPE);
  const paramsJson = JSON.stringify({ base, companies: ["acme", "globex", "initech"] });
  t.check(await runSourceCreate(box.root, { name: "jobs", options: { recipe: "jobs", param: [], paramsJson, every: "1h", retainAge: "90d" } }), 0);
  // A new source is building, and sends nothing for real until it is started.
  t.check(await runSourceStart(box.root, "jobs"), 0);
  await fs.writeFile(path.join(box.root, "_config", "schedules", "jobs-design-watch.scheduled-script.card"), WATCH);
  await fs.mkdir(path.join(box.root, "_tmp"), { recursive: true });

  // The recipe's fixtures: recorded responses, never the site. One case passes; one expects the wrong ids.
  const caseFiles = async (name: string, ids: string[]) => {
    const dir = path.join(trickDir, "fixtures", name);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "responses.json"), JSON.stringify({
      [`${base}/acme.json`]: { body: JSON.stringify([{ id: "1", title: "Designer" }]) },
      [`${base}/globex.json`]: { status: 500 },
      [`${base}/initech.json`]: { body: "[]" },
    }));
    await fs.writeFile(path.join(dir, "expect.json"), JSON.stringify({ kind: "ok", ids }));
  };
  await caseFiles("one-company-down", ["acme:1"]);
  await caseFiles("wrong", ["acme:2"]);
  const lines: string[] = [];
  const { log } = console;
  console.log = (...args) => { lines.push(args.join(" ")); };
  try {
    t.check(await runSourceTest(box.root, { name: "jobs" }), 1);
  } finally {
    console.log = log;
  }
  t.check(lines, ["pass one-company-down", 'FAIL wrong: ids are ["acme:1"], expected ["acme:2"]']);

  // Poll 1: a baseline. The watch's first run takes its position and passes nothing.
  t.check(await tick(box, "source-jobs"), { status: "ran", note: undefined });
  t.check((await tick(box, "jobs-design-watch")).status, "skipped");
  t.check(await notices(box), []);

  // Poll 2: one matching and one non-matching posting appear.
  postings.globex = [{ id: "1", title: "Accountant" }, { id: "2", title: "Design Lead" }, { id: "3", title: "Recruiter" }];
  t.check((await tick(box, "source-jobs")).status, "ran");
  t.check((await tick(box, "jobs-design-watch")).status, "ran");
  t.check(await notices(box), ["New design role: Design Lead (globex)"]);

  // Poll 3: nothing changed. The source defers with no-change; the watch has nothing to pass.
  t.check((await tick(box, "source-jobs")).status, "skipped");
  t.check((await tick(box, "jobs-design-watch")).status, "skipped");
  t.check(await notices(box), ["New design role: Design Lead (globex)"]);

  // A new design role appears while the watch's command fails: no notice, and the position does not move.
  postings.initech = [{ id: "7", title: "Brand designer" }];
  await fs.writeFile(path.join(box.root, "_tmp", "fail"), "");
  t.check((await tick(box, "source-jobs")).status, "ran");
  t.check((await tick(box, "jobs-design-watch")).status, "error");
  t.check(await notices(box), ["New design role: Design Lead (globex)"]);

  // The next watch run delivers the missed change, once.
  await fs.rm(path.join(box.root, "_tmp", "fail"));
  t.check((await tick(box, "jobs-design-watch")).status, "ran");
  t.check((await tick(box, "jobs-design-watch")).status, "skipped");
  t.check(await notices(box), ["New design role: Design Lead (globex)", "New design role: Brand designer (initech)"]);

  // One company's endpoint fails: its postings stay, and the run log names the target.
  postings.globex = 500;
  t.check((await tick(box, "source-jobs")).status, "ran");
  const { storeDir } = sourcePaths(box.root, "jobs");
  const state = await loadStore(storeDir);
  t.check(state.records.filter((r) => r.gone !== undefined), []);
  t.check(state.records.filter((r) => r.target === "globex").map((r) => r.id), ["globex:1", "globex:2", "globex:3"]);
  t.check((await readRuns(storeDir)).at(-1)?.failedTargets, { globex: "unreachable" });
});
