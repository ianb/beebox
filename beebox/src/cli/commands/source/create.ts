/**
 * bbx source create and bbx source stop: a source's two cards, written and
 * committed together. See plan:web-data-sources (Track B).
 */

import { builtinRecipe } from "../../../core/sources/recipes.js";
import { everyToCron, isSourceName, setSourceStatus, sharedSchedules, writeNewSource, type NewSource } from "../../../core/sources/lifecycle.js";
import { stageAndCommitPaths } from "../../../lib/git/core/operations.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { isValidTimeZone } from "../../../shared/zoned-time.js";
import { isRecord } from "../../../shared/is-record.js";
import { SourceSchema, type SourceFields } from "../../../schemas/source/schema.js";
import { trickEntryPoint } from "../../../core/sources/trick-path.js";
import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { getBoxTimeISO } from "../../../lib/time.js";

export interface SourceCreateOptions {
  recipe?: string | undefined;
  param: string[];
  paramsJson?: string | undefined;
  every?: string | undefined;
  cron?: string | undefined;
  timezone?: string | undefined;
  until?: string | undefined;
  retainAge?: string | undefined;
  retainCount?: string | undefined;
  retainAll?: boolean | undefined;
  onDemand?: boolean | undefined;
  schema?: string | undefined;
  returns?: string | undefined;
  ends?: string | undefined;
  session?: string | undefined;
  account?: string | undefined;
  body?: string | undefined;
}

function parseValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (_e) {
    // Not JSON: the value is the text itself (a URL, a word).
    return text;
  }
}

/** The params from `--params-json` and `--param k=v` (a later one wins), or a usage message. */
function paramsOf(options: SourceCreateOptions): Record<string, unknown> | string {
  let params: Record<string, unknown> = {};
  if (options.paramsJson !== undefined) {
    const parsed = parseValue(options.paramsJson);
    if (!isRecord(parsed)) return "--params-json takes a JSON object";
    params = { ...parsed };
  }
  for (const pair of options.param) {
    const eq = pair.indexOf("=");
    if (eq <= 0) return `--param takes key=value (got "${pair}")`;
    params[pair.slice(0, eq)] = parseValue(pair.slice(eq + 1));
  }
  return params;
}

function scheduleOf(name: string, options: SourceCreateOptions): NewSource["schedule"] | string | null {
  const given = [options.every, options.cron, options.onDemand === true ? "on-demand" : undefined].filter((v) => v !== undefined);
  if (given.length !== 1) return "give exactly one of --every <duration>, --cron <expression> and --on-demand";
  const { timezone } = options;
  if (options.onDemand === true) return timezone === undefined ? null : "--timezone goes with --cron or --every; an on-demand source has no schedule";
  if (timezone !== undefined && !isValidTimeZone(timezone)) return `--timezone ${timezone} is not an IANA time zone (America/Chicago)`;
  const cron = options.cron ?? everyToCron(options.every ?? "", name);
  if (cron === null) return `--every ${options.every ?? ""} is not a cadence cron can express; use a divisor of an hour or a day (15m, 1h, 6h, 1d) or --cron`;
  return { cron, ...(timezone === undefined ? {} : { timezone }), ...(options.until === undefined ? {} : { until: options.until }) };
}

const RETAIN_USAGE = "say how long a record is kept after it leaves the site: --retain-age <duration> (90d), --retain-count <n>, both (whichever keeps fewer), or --retain-all";

/** The card's record retention from the `--retain-*` flags, or a usage message. There is no default. */
function retentionOf(options: SourceCreateOptions): SourceFields["retention"] | string {
  const bounded = options.retainAge !== undefined || options.retainCount !== undefined;
  if (bounded === (options.retainAll === true)) return RETAIN_USAGE;
  if (!bounded) return { records: "all" };
  const count = options.retainCount === undefined ? undefined : Number(options.retainCount);
  return { records: { ...(options.retainAge === undefined ? {} : { age: options.retainAge }), ...(count === undefined ? {} : { count }) } };
}

/** The new source, or a usage message. */
function newSource(name: string, options: SourceCreateOptions): NewSource | string {
  if (!isSourceName(name)) return `a source name is letters, digits, "-" and "_" (got "${name}")`;
  if (options.recipe === undefined) return "give --recipe <name>: a built-in (feed) or a trick";
  const params = paramsOf(options);
  if (typeof params === "string") return params;
  const schedule = scheduleOf(name, options);
  if (typeof schedule === "string") return schedule;
  const retention = retentionOf(options);
  if (typeof retention === "string") return retention;
  // A built-in's schema and list meaning go on the card, so a view can pick sources by `schema`.
  const defaults = builtinRecipe(options.recipe)?.defaults ?? {};
  const schema = options.schema ?? defaults.schema;
  const returns = options.returns ?? defaults.returns;
  const candidate = {
    recipe: options.recipe,
    ...(Object.keys(params).length === 0 ? {} : { params }),
    ...(schema === undefined ? {} : { schema }),
    ...(returns === undefined ? {} : { returns }),
    ...(options.ends === undefined ? {} : { ends: options.ends }),
    ...(options.session === undefined ? {} : { session: options.session }),
    ...(options.account === undefined ? {} : { account: options.account }),
    retention,
    operating: "building",
    ...(schedule === null ? { "on-demand": true } : {}),
    ...(options.body === undefined ? {} : { body: options.body }),
  };
  const parsed = SourceSchema.frontmatterSchema.safeParse({ type: SourceSchema.type, ...candidate });
  if (!parsed.success) return parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  // eslint-disable-next-line no-restricted-syntax -- `candidate` was validated against the source schema on the line above
  const fields = candidate as SourceFields;
  return { name, fields, ...(schedule === null || schedule === undefined ? {} : { schedule }) };
}

export async function runSourceCreate(boxRoot: string, { name, options }: { name: string; options: SourceCreateOptions }): Promise<number> {
  const source = newSource(name, options);
  if (typeof source === "string") {
    console.error(`Error: ${source}`);
    return 2;
  }
  const { recipe } = source.fields;
  if (builtinRecipe(recipe) === undefined && (await trickEntryPoint(boxRoot, recipe)) === null) {
    console.error(`Error: no recipe named "${recipe}": not a built-in, and src/tricks/scripts/${recipe}/index.ts does not exist. Write the recipe first.`);
    return 1;
  }
  let paths: string[];
  try {
    paths = await writeNewSource(boxRoot, source);
  } catch (e) {
    if (errnoCode(e) !== "EEXIST") throw e;
    console.error(`Error: a source or schedule named for "${name}" already exists; pick another name or edit the card`);
    return 1;
  }
  console.log(`Created ${paths.join(" and ")}.`);
  console.log(source.schedule === undefined ? `Run it with: bbx source run ${name}` : `Schedule: ${source.schedule.cron}${source.schedule.timezone === undefined ? "" : ` ${source.schedule.timezone}`}. The first run is a baseline: it stores what is there and announces nothing.`);
  console.log(`It is marked building: it runs and stores records, its failures alert no one, and its watches send nothing. When it works, run: bbx source start ${name}`);
  try {
    await stageAndCommitPaths(boxRoot, { paths, message: `Source: ${name}`, trailers: { "Created-By": "bbx source create" } });
  } catch (e) {
    console.error(`The source is in place (${paths.join(", ")}); the commit failed: ${errorMessage(e)}. Do not recreate it.`);
  }
  return 0;
}

/** Start a source that is building or stopped: active, its schedule and watches enabled. */
export async function runSourceStart(boxRoot: string, name: string): Promise<number> {
  let source;
  try {
    source = await loadSource(boxRoot, name);
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
  if (source.status === "active") {
    console.log(`${name} is already active.`);
    return 0;
  }
  if (source.status === "finished" || source.status === "gone") {
    console.error(`Error: ${name} has ended (${source.status}); it is not started again. Create a new source, or edit the card if the ending was wrong.`);
    return 1;
  }
  const wasBuilding = source.status === "building";
  const paths = await setSourceStatus(boxRoot, { name, status: "active", watches: true, ...(wasBuilding ? { activeSince: getBoxTimeISO(boxRoot) } : {}) });
  console.log(wasBuilding
    ? `Started ${name}. From now its failures get a response and its watches send for real; a watch passes no change made before now.`
    : `Started ${name} and enabled ${paths.length - 1} schedule(s) that run or watch it.`);
  await stageAndCommitPaths(boxRoot, { paths, message: `Source started: ${name}`, trailers: { "Created-By": "bbx source start" } });
  return 0;
}

export async function runSourceStop(boxRoot: string, { name, reason }: { name: string; reason: string | undefined }): Promise<number> {
  let paths: string[];
  try {
    paths = await setSourceStatus(boxRoot, { name, status: "stopped", watches: true, ...(reason === undefined ? {} : { reason }) });
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
    console.error(`Error: no source named "${name}"`);
    return 1;
  }
  console.log(`Stopped ${name} and disabled ${paths.length - 1} schedule(s) that run or watch it. Its records and history stay; to resume: bbx source start ${name}`);
  for (const shared of await sharedSchedules(boxRoot, name)) console.log(`Left enabled: ${shared}, which also reads another source. Its commands over ${name} do nothing while ${name} is stopped.`);
  await stageAndCommitPaths(boxRoot, { paths, message: `Source stopped: ${name}`, trailers: { "Created-By": "bbx source stop" } });
  return 0;
}
