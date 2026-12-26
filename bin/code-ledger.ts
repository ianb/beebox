/**
 * The code ledger: an accounting of every source file in `beebox/`.
 * Plan and vocabulary: plan:code-ledger. Data: `dev/code-ledger/`.
 *
 *   node --import tsx bin/code-ledger.ts facts            measure the recorded commit
 *   node --import tsx bin/code-ledger.ts packet <slice>   what a survey worker starts from
 *   node --import tsx bin/code-ledger.ts check [<slice>]  validate one slice, or everything
 *   node --import tsx bin/code-ledger.ts price            write prices.json: totals and each decision
 *   node --import tsx bin/code-ledger.ts remove <feature>...  what removing them would free
 *   node --import tsx bin/code-ledger.ts usage <server.json> <local.json>  publish usage counts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { checkSlice } from "./lib/code-ledger/check.js";
import { findClones } from "./lib/code-ledger/clones.js";
import { collectFacts } from "./lib/code-ledger/facts.js";
import { packetFor } from "./lib/code-ledger/packet.js";
import { idlePaths, priceLedger } from "./lib/code-ledger/price.js";
import { removableFor } from "./lib/code-ledger/removable.js";
import type { Row } from "./lib/code-ledger/schema.js";
import { isTest } from "./lib/code-ledger/slices.js";
import { readSnapshot, searchFiles } from "./lib/code-ledger/snapshot.js";
import { dataDir, loadDecisions, loadFacts, loadFeatures, loadRows, loadSlices, repoRoot } from "./lib/code-ledger/store.js";
import { listSubscriptions, listSurfaces, surfaceMatches } from "./lib/code-ledger/surfaces.js";
import { rawUsageSchema, usageOf } from "./lib/code-ledger/usage.js";

function report(problems: string[]): void {
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}

async function facts(): Promise<void> {
  const collected = await collectFacts({ repoRoot, config: loadSlices() });
  report(collected.problems);
  const { files, tests, ...head } = collected.facts;
  const lines = (list: unknown[]): string => list.map((row) => JSON.stringify(row)).join(",\n");
  writeFileSync(
    join(dataDir, "facts.json"),
    `${JSON.stringify(head).slice(0, -1)},\n"files":[\n${lines(files)}\n],\n"tests":[\n${lines(tests)}\n]}\n`,
  );
}

function packet(slice: string): void {
  const { text } = readSnapshot({ repoRoot, commit: loadSlices().commit });
  const source = [...text].filter(([path]) => /^beebox\/.*\.tsx?$/.test(path) && !isTest(path) && !path.includes("/test/"));
  console.log(packetFor({ facts: loadFacts(), slice, clones: findClones(new Map(source)) }));
}

function check(only: string | undefined): void {
  const config = loadSlices();
  const snapshot = readSnapshot({ repoRoot, commit: config.commit });
  const features = loadFeatures();
  const loaded = new Map(config.slices.map((slice) => [slice.id, loadRows(slice.id)]));
  const allRows = new Map<string, Row>([...loaded.values()].flatMap(({ rows }) => rows.map((row) => [row.path, row])));
  const problems: string[] = [];
  for (const [slice, { rows, problems: shape }] of loaded) {
    if (only !== undefined && only !== slice) continue;
    problems.push(
      ...shape,
      ...checkSlice({
        slice,
        rows,
        allRows,
        facts: loadFacts(),
        features,
        text: snapshot.text,
        paths: new Set(snapshot.paths),
        search: ({ search, within }) => searchFiles({ repoRoot, commit: config.commit, search, within }),
      }),
    );
  }
  if (only === undefined) {
    const patterns = features.flatMap((feature) => feature.surfaces);
    const unowned = listSurfaces(snapshot).filter((surface) => !patterns.some((pattern) => surfaceMatches(pattern, surface)));
    problems.push(...unowned.map((surface) => `surface ${surface} has no feature`));
  }
  report(problems);
}

function usage(serverFile: string, localFile: string): void {
  const read = (file: string): z.infer<typeof rawUsageSchema> => rawUsageSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  const server = read(serverFile);
  const local = read(localFile);
  const snapshot = readSnapshot({ repoRoot, commit: loadSlices().commit });
  const unlogged = listSubscriptions(snapshot);
  const rows = listSurfaces(snapshot).map((surface) =>
    JSON.stringify({ surface, server: unlogged.has(surface) ? null : usageOf(surface, server), local: usageOf(surface, local) }),
  );
  const head = {
    serverBoxes: server.boxes,
    localBoxes: local.boxes,
    requestLog: [server.access?.first, server.access?.until],
    requestLogMisses: "calls made on the server itself, such as bbx commands, and WebSocket subscriptions",
    commandLog: "agent transcripts since 2026-10-25, when boxes moved to their own users",
  };
  writeFileSync(join(dataDir, "usage.json"), `${JSON.stringify(head).slice(0, -1)},\n"surfaces":[\n${rows.join(",\n")}\n]}\n`);
}

function remove(ids: string[]): void {
  const rows = loadSlices().slices.flatMap((slice) => loadRows(slice.id).rows);
  const result = removableFor({ removed: new Set(ids), rows, facts: loadFacts() });
  console.log(`${String(result.files.length)} files, ${String(result.lines)} lines; ${String(result.tests.length)} tests, ${String(result.testLines)} lines`);
  console.log(`edit first:\n${result.edits.map((path) => `  ${path}`).join("\n")}`);
}

function price(): void {
  const { text } = readSnapshot({ repoRoot, commit: loadSlices().commit });
  const rows = loadSlices().slices.flatMap((slice) => loadRows(slice.id).rows);
  const decisions = loadDecisions();
  const prices = priceLedger({ rows, facts: loadFacts(), decisions, text });
  report(idlePaths(decisions, prices));
  writeFileSync(join(dataDir, "prices.json"), `${JSON.stringify(prices, null, 1)}\n`);
}

const [command, ...args] = process.argv.slice(2);
if (command === "facts") await facts();
else if (command === "packet" && args[0] !== undefined) packet(args[0]);
else if (command === "price") price();
else if (command === "check") check(args[0]);
else if (command === "usage" && args[0] !== undefined && args[1] !== undefined) usage(args[0], args[1]);
else if (command === "remove" && args.length > 0) remove(args);
else {
  console.error("usage: bin/code-ledger.ts facts | packet <slice> | check [<slice>] | price | remove <feature>... | usage <server.json> <local.json>");
  process.exitCode = 2;
}
