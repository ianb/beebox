import type { ClockStart } from "../core/wall-clock.js";
import { formatValue, longestRun } from "../core/format.js";
import type { LogLevel } from "../core/types.js";

export type TranscriptEntry =
  | { kind: "log"; tick: number; level: LogLevel; message: string }
  | { kind: "param"; tick: number; name: string; value: number | boolean | string }
  | { kind: "input"; tick: number; input: string; verdict: string }
  | {
      kind: "image";
      history?: string;
      tick: number;
      labels: string[];
      file: string;
      unchanged: boolean;
      zooms: readonly { file: string; label: string }[];
    }
  /** A step that threw: the tick (undefined before tick 0), the step, `Name: message`, and the figure's lines. */
  | { kind: "error"; tick: number | undefined; step: string; text: string; at: readonly string[] }
  /** Preformatted text under the tick's image (`--scene`). */
  | { kind: "block"; tick: number; text: string };

export interface RunMeta {
  sketchPath: string;
  seed: number;
  /** The run's `u.clock.date`. */
  today: string;
  clock?: ClockStart;
  tickRate: number;
  ticks: number;
  untimed?: boolean;
  inputsPath: string | undefined;
  width: number;
  height: number;
  /** Where the size came from: the figure's `size` export, that export called with the starting params, or the default. */
  sizeFrom?: "export" | "params" | "default";
  /** The device pixel ratio (`--ratio`). */
  ratio?: number;
  /** The GPU adapter the scene renderer drew with. */
  adapter?: string;
}

const SIZE_NOTE = {
  export: "",
  default: " (the default: the figure exports no size; set it with export const size = { width, height })",
  params: " (from the figure's size(params) at the starting params; a later param change does not resize)",
};

function renderHeader(meta: RunMeta): string {
  return [
    "# dapple transcript",
    "",
    `- figure: \`${meta.sketchPath}\``,
    `- seed: ${meta.seed}`,
    `- today: ${meta.today}`,
    ...(meta.clock ? [`- clock: ${meta.clock.instant} ${meta.clock.zone} ${JSON.stringify(meta.clock.reading)}`] : []),
    ...(meta.untimed ? [`- actions: ${Math.max(0, meta.ticks - 1)}`] : [`- tick rate: ${meta.tickRate}`, `- ticks: ${meta.ticks}`]),
    `- inputs: ${meta.inputsPath === undefined ? "none" : `\`${meta.inputsPath}\``}`,
    `- logical size: ${meta.width}x${meta.height}${SIZE_NOTE[meta.sizeFrom ?? "export"]}`,
    ...(meta.ratio === undefined ? [] : [`- ratio: ${meta.ratio}`]),
    ...(meta.adapter === undefined ? [] : [`- adapter: ${meta.adapter}`]),
  ].join("\n");
}

function renderImage(entry: {
  tick: number;
  labels: string[];
  file: string;
  unchanged: boolean;
  zooms: readonly { file: string; label: string }[];
}, unit: string): string {
  const suffix = entry.labels.length > 0 ? ` — ${entry.labels.join(", ")}` : "";
  const heading = `### ${unit} ${entry.tick}${suffix}${entry.unchanged ? " (unchanged)" : ""}`;
  const zooms = entry.zooms.map((z) => `\n\nzoom ${z.label}\n![${unit} ${entry.tick} zoom ${z.label}](${z.file})`);
  return `${heading}\n![${unit} ${entry.tick}${suffix}](${entry.file})${zooms.join("")}`;
}

/** `tick N: error in <step>: Name: message (at the figure's line)`, the line a failed run ends with; `RunResult.errors` holds the same text. */
export function errorLine(entry: { tick: number | undefined; step: string; text: string; at: readonly string[] }, unit?: string): string {
  const at = entry.at[0] === undefined ? "" : ` (at ${entry.at[0]})`;
  return `${entry.tick === undefined ? "" : `${unit ?? "tick"} ${entry.tick}: `}error in ${entry.step}: ${entry.text}${at}`;
}

function renderEntry(entry: TranscriptEntry, unit: string): string {
  switch (entry.kind) {
    case "log":
      return `**[${unit} ${entry.tick}]** ${entry.level}: ${entry.message}`;
    case "param":
      return `**[${unit} ${entry.tick}]** param: ${entry.name} → ${formatValue(entry.value)}`;
    case "input":
      return `**[${unit} ${entry.tick}]** ${entry.input} → ${entry.verdict}`;
    case "image":
      return renderImage(entry, unit);
    case "error": {
      const at = entry.at.length === 0 ? "" : `\n\n\`\`\`\n${entry.at.map((line) => `  at ${line}`).join("\n")}\n\`\`\``;
      return `${errorLine(entry, unit)}${at}`;
    }
    case "block": {
      // Longer than any backtick run in the text (a popup's Markdown can hold a fence), so the block cannot end early.
      const fence = "`".repeat(Math.max(3, longestRun(entry.text, "`") + 1));
      return `${fence}\n${entry.text}\n${fence}`;
    }
  }
}

/** Render the full transcript.md body: metadata header then chronological entries. */
export function renderTranscript(meta: RunMeta, entries: readonly TranscriptEntry[]): string {
  const blocks = [renderHeader(meta), ...entries.map(e => renderEntry(e, meta.untimed ? "input" : "tick"))];
  return `${blocks.join("\n\n")}\n`;
}
