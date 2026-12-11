/**
 * What a build eval scenario is: a person's request, a fixture site, and the
 * steps the harness runs after the build. Scenarios live in `scenarios/` and
 * are listed by `scenarios.ts`. Guide: docs/testing/build-evals.md.
 */

/** One file the fixture site serves, by URL path (`/availability.json`). */
export interface SiteFile {
  body: string;
  contentType: string;
}

/** A request as the fixture site's handler sees it. */
export interface SiteRequest {
  path: string;
  query: URLSearchParams;
}

/** An answer from a scenario's own handler. */
export interface SiteAnswer {
  status: number;
  body: string;
  contentType: string;
}

/** The fixture site's content. `handle` answers before the files do; return null to fall through. */
export interface SiteSpec {
  files: Record<string, SiteFile>;
  handle?: (request: SiteRequest, files: Readonly<Record<string, SiteFile>>) => SiteAnswer | null;
}

/** A change to the fixture site before a step's ticks. */
export type SiteMutation =
  | { kind: "set-file"; path: string; file: SiteFile }
  | { kind: "remove-file"; path: string }
  /** Every request is dropped without an answer. */
  | { kind: "down" }
  /** Every request answers this status. */
  | { kind: "status"; status: number }
  /** Back to normal answers. */
  | { kind: "up" };

/**
 * Which schedule cards a step ticks. The harness cannot know the names the
 * builder chose: "sources" is every schedule card the build added whose
 * `runs:` holds `bbx source run`, "watches" every other card the build added.
 */
export type TickSelection = "sources" | "watches" | "all";

/** A notice count: exact, or a range. */
export type CountExpectation = number | { min?: number; max?: number };

/** Some file under `dir` (relative to the box) whose name matches `name`, and whose text matches `contains` when given. */
export interface FileExpectation {
  dir: string;
  name: RegExp;
  contains?: RegExp;
  /** True: such a file must exist. False: none may. */
  present: boolean;
}

export interface StepExpectations {
  /** New notices (intent lines in `.beebox/notifications.jsonl`) during the step. */
  notices?: CountExpectation;
  /** Each pattern matches at least one new notice's title and body. */
  noticeIncludes?: RegExp[];
  /** No new notice matches any of these. */
  noticeExcludes?: RegExp[];
  files?: FileExpectation[];
  /** Each pattern matches the joined `bbx source status` output of the build's sources. */
  sourceStatus?: RegExp[];
  /** At most this many requests reach the fixture site during the step. */
  maxRequests?: number;
}

export interface Step {
  label: string;
  site?: SiteMutation[];
  /**
   * Box time for the step's ticks: an ISO time, or an offset from the start
   * of the scheduler phase (`+0m`, `+35m`, `+30d`). Omitted: real time.
   */
  time?: string;
  tick: TickSelection;
  /**
   * Tick as the scheduler would at this box time (`bbx tick --script` without
   * `--force`), so a card that is not due, past its `until`, or disabled does
   * not run. Default: forced. A one-time card (`at:`) is never forced.
   */
  due?: boolean;
  expect: StepExpectations;
}

/** What a scenario is built from: the fixture site's base URL, and the time the run started. */
export interface ScenarioContext {
  base: string;
  now: Date;
}

export interface Scenario {
  name: string;
  /** One line for `build-eval list`. */
  summary: string;
  /** The person's words, verbatim, with the fixture site's URL. No hints. */
  request: (base: string) => string;
  /** The site's starting content (served to the builder too). */
  site: (context: ScenarioContext) => SiteSpec;
  steps: (context: ScenarioContext) => Step[];
}

/** A JSON file for a site. */
export function jsonFile(value: unknown): SiteFile {
  return { body: `${JSON.stringify(value, null, 1)}\n`, contentType: "application/json" };
}

/** An HTML file for a site. */
export function htmlFile(body: string): SiteFile {
  return { body, contentType: "text/html; charset=utf-8" };
}
