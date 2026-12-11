// Fixtures for source tests: a source card and a record schema in a temp box,
// and a fake recipe launcher that returns queued results.

import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { LaunchRecipe, RecipeRequest } from "../../src/core/sources/recipe.js";
import type { RunOk, RunResult, SourceRecord } from "../../src/core/sources/result.js";
import type { SendNotice } from "../../src/core/sources/respond/deliver.js";
import { isWaiting, type RunSourceOutcome, type RunWaiting } from "../../src/core/sources/run/core.js";
import { boxRecordSchemaPath } from "../../src/core/sources/record-schemas.js";
import { sourcePaths } from "../../src/core/sources/paths.js";

/** A posting: `{ title, company }`. */
export const POSTING_SCHEMA = {
  type: "object",
  required: ["title"],
  properties: { title: { type: "string" }, company: { type: "string" } },
  additionalProperties: false,
};

export async function writeRecordSchema(boxRoot: string, { name, schema }: { name: string; schema: unknown }): Promise<void> {
  const file = path.join(boxRoot, boxRecordSchemaPath(name));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(schema, null, 2));
}

/** Write `<name>.source.card` with the given frontmatter lines. A card that names no retention gets 90 days. */
export async function writeSourceCard(boxRoot: string, { name, frontmatter }: { name: string; frontmatter: string[] }): Promise<void> {
  const { card } = sourcePaths(boxRoot, name);
  await fs.mkdir(path.dirname(card), { recursive: true });
  const lines = frontmatter.some((line) => line.startsWith("retention:")) ? frontmatter : [...frontmatter, "retention: { records: { age: 90d } }"];
  await fs.writeFile(card, `---\n${lines.join("\n")}\n---\n`);
}

export const posting = (id: string, title: string): SourceRecord => ({ id, data: { title } });
export const okResult = (records: SourceRecord[], extra?: Partial<RunOk>): RunOk => ({ kind: "ok", records, coverage: "complete", warnings: [], ...extra });

export interface FakeRecipe {
  launch: LaunchRecipe;
  /** The requests the runner made, in order. */
  requests: RecipeRequest[];
  /** Queue the result of the next run. */
  next(result: RunResult | { raw: unknown }): void;
}

class EmptyFakeRecipeError extends Error {
  constructor() {
    super("the fake recipe was launched with no result queued");
    this.name = "EmptyFakeRecipeError";
  }
}

export function fakeRecipe(): FakeRecipe {
  const queue: unknown[] = [];
  const requests: RecipeRequest[] = [];
  return {
    requests,
    next: (result) => { queue.push("raw" in result ? result.raw : result); },
    launch: (request) => {
      requests.push(request);
      if (queue.length === 0) return Promise.reject(new EmptyFakeRecipeError());
      return Promise.resolve({ defaults: {}, result: queue.shift() });
    },
  };
}

export interface FakeSender {
  send: SendNotice;
  /** Titles of the notices sent, in order. */
  sent: string[];
  /** While false, notices reach no channel. */
  reachable: boolean;
}

export function fakeSender(): FakeSender {
  const sender: FakeSender = {
    sent: [],
    reachable: true,
    send: (notice) => {
      if (sender.reachable) sender.sent.push(notice.title);
      return Promise.resolve(sender.reachable);
    },
  };
  return sender;
}

/** A sender for tests that expect no notice: it records nothing and reports delivery. */
export const quietSend: SendNotice = () => Promise.resolve(true);

class UnexpectedWaitError extends Error {
  constructor(reason: string) {
    super(`the run waited: ${reason}`);
    this.name = "UnexpectedWaitError";
  }
}

/** The outcome of a run that must have reached the recipe. */
export function ran(outcome: RunSourceOutcome | RunWaiting): RunSourceOutcome {
  if (isWaiting(outcome)) throw new UnexpectedWaitError(outcome.waiting);
  return outcome;
}
