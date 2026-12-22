/**
 * Read a press on a figure in select mode: the point, the drawings under it, the
 * figure's state at that instant, and what the figure is embedded in. Reads
 * only; the figure is not touched. The caller holds the result until the click
 * ends the press, since a playing figure moves on.
 */
import { FIGURE_INPUTS_MAX_BYTES, figurePointLabel, figurePointPosition, figureStatePath, figureStateWords, inputsBytes, type FigurePoint, type FigureState } from "@shared/figure-point";
import type { AddSelectionInput } from "../selection/position";
import { figureAround, type DappleMount, type MountedFigure } from "./registry";

/** A figure's own control outside its drawing (a slider, a Play button): it works as usual in select mode. */
const CONTROLS = "button, input, textarea, select, label, a";

export interface FigurePress {
  /** The figure's mount element. */
  element: Element;
  selection: AddSelectionInput;
}

interface PressEvent { target: EventTarget | null; clientX: number; clientY: number; pointerType?: string }

/** Half a fingertip, in CSS pixels: how far a tap can land from what the person meant. */
const FINGER = 22;

type Place = Pick<FigurePoint, "x" | "y" | "width" | "height" | "tapError" | "targets">;

/** Where the event is, in CSS pixels, in the picture it landed on, or in the figure's box when that is no picture. */
function boxPlace(element: Element, event: PressEvent): Place {
  const picture = event.target instanceof Element ? event.target.closest("canvas, svg, img") : null;
  const rect = (picture !== null && element.contains(picture) ? picture : element).getBoundingClientRect();
  return { x: Math.round(event.clientX - rect.left), y: Math.round(event.clientY - rect.top), width: Math.round(rect.width), height: Math.round(rect.height), tapError: event.pointerType === "touch" ? FINGER : null, targets: [] };
}

/** The place in a running dapple figure, or undefined off its canvas. */
function canvasPlace({ handle }: DappleMount, event: PressEvent): Place | undefined {
  const at = handle.pointAt(event);
  if (at === undefined) return undefined;
  // The figure may be shown smaller than its own units: measure a fingertip in them, to whichever side is on the canvas.
  const { clientX, clientY } = event;
  const beside = handle.pointAt({ clientX: clientX + FINGER, clientY }) ?? handle.pointAt({ clientX: clientX - FINGER, clientY });
  return { ...at, targets: [...at.targets], tapError: event.pointerType !== "touch" ? null : beside === undefined ? FINGER : Math.abs(beside.x - at.x) };
}

function hasRun(mount: DappleMount): boolean {
  return mount.handle.seed !== undefined;
}

/**
 * Whether the event is on the figure's drawing, rather than on a control beside
 * it. A button or card a figure lays over its canvas is part of the drawing.
 */
export function onDrawing(event: PressEvent): boolean {
  const found = figureAround(event.target);
  if (found === null) return false;
  const running = found.figure.mounts.filter(hasRun);
  if (running.length > 0) return running.some((m) => m.handle.pointAt(event) !== undefined);
  return !(event.target instanceof Element && event.target.closest(CONTROLS) !== null);
}

/** The recorded half of a point: its state in words and, unless it is too long, the file to save. */
function recorded(a: { figure: MountedFigure; mount: DappleMount; place: Place }): Pick<FigurePoint, "state" | "stateFile"> & { save?: { id: string; state: FigureState } } {
  const { figure, mount: { handle, ownModule }, place } = a;
  const now = handle.recording();
  if (now === undefined) return { state: "state not recorded: the figure was not running", stateFile: null };
  const { seed, at, exact, params, inputs } = now;
  // dapple writes each entry with its `type`; the server's schema checks it.
  const recording = { seed, at, exact, params: { ...params }, inputs: inputs.filter((i): i is { type: string } => typeof i === "object" && i !== null && "type" in i && typeof i.type === "string") };
  const bytes = inputsBytes(recording.inputs);
  const tooLong = bytes > FIGURE_INPUTS_MAX_BYTES ? bytes : null;
  const state = figureStateWords({ timed: handle.accepts?.time !== "none", paused: handle.paused, params: handle.params, recording, ownModule, tooLong });
  if (tooLong !== null) return { state, stateFile: null };
  const id = crypto.randomUUID();
  return { state, stateFile: figureStatePath(id), save: { id, state: { version: 1, card: figure.card, embed: figure.embed, point: { x: place.x, y: place.y }, recording } } };
}

/** The press, or null when it is not on a figure's drawing. `hostPosition` words where the figure is in what embeds it. */
export function figurePress(event: PressEvent, hostPosition: (element: Element, host: string | null) => string): FigurePress | null {
  const found = figureAround(event.target);
  if (found === null || !onDrawing(event)) return null;
  const { element, figure } = found;
  let place = boxPlace(element, event);
  let mount: DappleMount | undefined = figure.mounts[0];
  for (const candidate of figure.mounts) {
    const inside = canvasPlace(candidate, event);
    if (inside === undefined) continue;
    place = inside;
    mount = candidate;
  }
  const state = figure.runtime !== "dapple" ? { state: `state not recorded: only dapple figures can be rendered again (this one is ${figure.runtime})`, stateFile: null }
    : mount === undefined ? { state: "state not recorded: the figure was not running", stateFile: null }
    : recorded({ figure, mount, place });
  const { save, ...words } = { save: undefined, ...state };
  const host = figure.host === undefined ? null : { ref: figure.host, position: hostPosition(element, figure.host) };
  return {
    element,
    selection: {
      ref: figure.card,
      text: figurePointLabel(figure.name, place.targets),
      position: figurePointPosition(place),
      figure: { ...place, embed: figure.embed, host, ...words },
      ...(save === undefined ? {} : { save }),
    },
  };
}
