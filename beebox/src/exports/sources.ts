/**
 * Public surface of `beebox/sources`: what a source recipe (a box trick)
 * imports. `defineSource` runs the recipe for one request; the types describe
 * the context it receives and the run result it returns. See
 * `docs/box/sources.md`.
 */
export { defineSource } from "../core/sources/define/trick.js";
export type { OkOptions, SourceContext, SourceDefinition } from "../core/sources/define/core.js";
export type { FetchOptions, FetchOutcome, Fetched } from "../core/sources/define/fetch.js";
export type { Coverage, FileRef, KeepRecord, ReadRecord, RunFailure, RunOk, RunResult, SourceRecord, Warning } from "../core/sources/result.js";
