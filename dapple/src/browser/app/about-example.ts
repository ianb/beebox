// The examples page's "What it shows" panel and its frames-per-second readout.
// The build (src/browser/build.ts) embeds each example's source in the page as
// JSON in `<script id="example-sources">`, keyed by the example's id; the
// panel shows the source's header comment as the example's point, and the
// whole source under "Code".
import type { SceneFigure } from "../mount.js";

/** Each example's source, from the page; empty when the page has none (a test page). */
export function exampleSources(): Readonly<Record<string, string>> {
  const raw = document.getElementById("example-sources")?.textContent ?? "";
  if (raw === "") return {};
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) return {};
  return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === "string"));
}

/** The header comment's text, as one paragraph: what the example is for. */
export function headerText(source: string): string {
  const lines: string[] = [];
  for (const line of source.split("\n")) {
    if (!line.startsWith("//")) break;
    lines.push(line.replace(/^\/\/ ?/u, ""));
  }
  return lines.join(" ").replace(/\s+/gu, " ").trim();
}

/** Fill `host` with the example's point and its code. */
export function showAbout(host: HTMLElement, source: string | undefined): void {
  host.replaceChildren();
  if (source === undefined) return;
  const point = document.createElement("p");
  point.className = "about-point";
  point.textContent = headerText(source);
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Code";
  const pre = document.createElement("pre");
  pre.className = "about-code";
  pre.textContent = source;
  details.append(summary, pre);
  host.append(point, details);
}

/**
 * Frames per second, from the figure's presented frames, written to `readout`
 * once a second while `live()` holds. Show the model's request during sleep.
 */
export function meterFps(figure: SceneFigure, io: { readout: HTMLElement; live: () => boolean }): void {
  let last = { at: performance.now(), presents: figure.surface.presents };
  const tick = (): void => {
    if (!io.live()) return;
    const now = performance.now();
    const presents = figure.surface.presents;
    const fps = (presents - last.presents) / ((now - last.at) / 1000);
    const { atRest, asleepUntil } = figure.runtime;
    io.readout.textContent = atRest ? "At rest" : asleepUntil !== undefined ? `Next at tick ${asleepUntil}` : `${fps.toFixed(0)} frames/s`;
    last = { at: now, presents };
    setTimeout(tick, 1000);
  };
  setTimeout(tick, 1000);
}
