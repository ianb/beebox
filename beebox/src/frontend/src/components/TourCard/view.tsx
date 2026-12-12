/**
 * TourCard — renderer for `tour` cards (`plan:conversation-strip`,
 * Track B). A tour is an ordered list of beats (`##` sections of the body)
 * with one named current by the `current` field.
 *
 * In the conversation strip it shows the beat titles in one row and the
 * selected beat's content below (`beat-selection.ts`). Elsewhere it shows
 * the introduction and every beat in order, with the current one marked.
 * Links go through `onNavigate`, so a card link opens beside the
 * conversation and a `control:` link points at the control.
 */

import { useState } from "react";
import { parseTourBeats, currentBeatIndex, type TourBeat } from "@shared/tour-beats";
import { Markdown } from "../Markdown/body";
import { Heading } from "../ui/Heading";
import { Badge } from "../ui/Badge";
import { Stack } from "../ui/Stack";
import { List } from "../ui/List";
import { bbxSource } from "../../lib/source-tag";
import { selectedBeatIndex, tourCurrent, type BeatPick } from "./beat-selection";
import type { RendererProps } from "../../file-type-registry";

type Navigate = RendererProps["onNavigate"];

/** How far a step's point reaches into the next step, in px; the strip is {@link STEP_HEIGHT} tall. */
const POINT = 8;
const STEP_HEIGHT = 24;

/**
 * One end of a step: the notch it takes on the left, or the point it makes on
 * the right. Fill and 1 px edge are drawn in SVG so the angled edges match the
 * straight ones; the viewBox is in pixels, so a half-pixel offset lands the
 * edge on the same row as the middle's `border-y`.
 */
function StepEnd({ side, fill, stroke }: { side: "notch" | "point"; fill: string; stroke: string }) {
  const mid = STEP_HEIGHT / 2;
  const bottom = STEP_HEIGHT - 0.5;
  const shape = side === "notch"
    ? { area: `0,0 ${POINT},0 ${POINT},${STEP_HEIGHT} 0,${STEP_HEIGHT} ${POINT},${mid}`, edge: `${POINT},0.5 0,0.5 ${POINT},${mid} 0,${bottom} ${POINT},${bottom}` }
    : { area: `0,0 ${POINT},${mid} 0,${STEP_HEIGHT}`, edge: `0,0.5 ${POINT},${mid} 0,${bottom}` };
  return (
    <svg width={POINT} height={STEP_HEIGHT} viewBox={`0 0 ${POINT} ${STEP_HEIGHT}`} overflow="visible" aria-hidden="true" className="shrink-0">
      <polygon points={shape.area} className={fill} />
      <polyline points={shape.edge} fill="none" strokeWidth={1} strokeLinejoin="miter" className={stroke} />
    </svg>
  );
}

/**
 * The steps as one chevron strip: each step's right edge is a point and the
 * next step's left edge is a matching notch, flush against it. The first
 * step's left edge is square. Ends are shapes, not characters, so the titles
 * read and copy as plain text.
 */
function BeatTitles({ beats, currentIndex, selected, onPick }: {
  beats: readonly TourBeat[]; currentIndex: number | null; selected: number | null; onPick: (title: string) => void;
}) {
  return (
    <List ordered direction="wrap" gap="xs" aria-label="Steps">
      {beats.map((beat, index) => {
        const current = index === currentIndex;
        const picked = index === selected;
        const fill = picked ? "fill-primary-50" : "fill-white group-hover:fill-warm-100";
        const bg = picked ? "bg-primary-50" : "bg-white group-hover:bg-warm-100";
        const stroke = current ? "stroke-primary" : "stroke-warm-300";
        const border = current ? "border-primary" : "border-warm-300";
        return (
          // The negative right margin (the point's depth plus the List's gap) seats the next step's notch flush on this point.
          // The current step sits above its neighbors so its colored edge is not drawn over.
          <li key={beat.title} className={`-mr-[12px] last:mr-0 ${current ? "relative z-10" : ""}`}>
            <button type="button" aria-current={current ? "step" : undefined} aria-pressed={picked}
              onClick={() => onPick(beat.title)}
              className={`group flex h-6 items-stretch text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${current ? "font-semibold text-primary-dark" : "text-warm-700"}`}>
              {index === 0
                ? <span className={`w-2 shrink-0 rounded-l border-y border-l ${bg} ${border}`} />
                : <StepEnd side="notch" fill={fill} stroke={stroke} />}
              <span className={`flex items-center whitespace-nowrap border-y px-1 ${bg} ${border}`}>{beat.title}</span>
              <StepEnd side="point" fill={fill} stroke={stroke} />
            </button>
          </li>
        );
      })}
    </List>
  );
}

function StripTour({ path, beats, introduction, current, onNavigate }: {
  path: string; beats: readonly TourBeat[]; introduction: string; current: string | undefined; onNavigate: Navigate;
}) {
  const [picked, setPicked] = useState<BeatPick | null>(null);
  const selected = selectedBeatIndex({ beats, current, picked });
  const beat = selected === null ? undefined : beats[selected];
  const markdown = beat === undefined ? introduction : beat.markdown;
  return (
    <Stack gap="sm" className="px-3 py-2">
      <BeatTitles beats={beats} currentIndex={currentBeatIndex(beats, current)} selected={selected} onPick={(title) => setPicked({ title, current })} />
      {markdown === "" ? null : <div className="text-sm"><Markdown prose="block" onNavigate={onNavigate} basePath={path}>{markdown}</Markdown></div>}
    </Stack>
  );
}

function FullTour({ path, beats, introduction, current, onNavigate }: {
  path: string; beats: readonly TourBeat[]; introduction: string; current: string | undefined; onNavigate: Navigate;
}) {
  const currentIndex = currentBeatIndex(beats, current);
  return (
    <Stack gap="md" className="bbx-card-content">
      {introduction === "" ? null : <Markdown prose="block" onNavigate={onNavigate} basePath={path}>{introduction}</Markdown>}
      {beats.map((beat, index) => (
        <section key={beat.title} aria-current={index === currentIndex ? "step" : undefined}>
          <Heading level={2}>
            {beat.title}
            {index === currentIndex ? <Badge tone="accent" size="sm" className="ml-2 align-middle">Current</Badge> : null}
          </Heading>
          {beat.markdown === "" ? null : <Markdown prose="block" onNavigate={onNavigate} basePath={path}>{beat.markdown}</Markdown>}
        </section>
      ))}
    </Stack>
  );
}

export function TourCard({ data, onNavigate, mode }: RendererProps) {
  const { introduction, beats } = parseTourBeats(data.body ?? "");
  const current = tourCurrent(data.frontmatter);
  const props = { path: data.path, beats, introduction, current, onNavigate };
  return (
    <div {...bbxSource("card", data.path)}>
      {mode === "strip" ? <StripTour {...props} /> : <FullTour {...props} />}
    </div>
  );
}
