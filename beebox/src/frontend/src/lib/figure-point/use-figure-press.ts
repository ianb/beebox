/**
 * Select mode over figures. A press on a figure's drawing is read at once and
 * kept from the figure, so it neither acts on it nor enters its recording; a
 * press on a control beside the drawing goes through as usual. React's capture
 * handlers run at the page root, before the figure's own listeners.
 */
import { useRef, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { ownsSelection, positionInHost } from "../selection/capture-roots";
import { figurePress, onDrawing, type FigurePress } from "./press";
import { figureAround } from "./registry";

export function useFigurePress({ containerRef, pointMode }: { containerRef: RefObject<HTMLElement | null>; pointMode: boolean }) {
  // The press in progress: what it read, or "control".
  const pressRef = useRef<FigurePress | "control" | null>(null);
  const owns = (target: EventTarget): boolean => pointMode && containerRef.current !== null && target instanceof Node && ownsSelection(containerRef.current, target);
  const held = (): boolean => pressRef.current !== null && pressRef.current !== "control";

  const begin = (event: PointerEvent): void => {
    pressRef.current = null;
    if (!owns(event.target)) return;
    const press = figurePress(event, positionInHost);
    pressRef.current = press ?? (figureAround(event.target) === null ? null : "control");
    if (press !== null) event.stopPropagation();
  };
  const handlePointer = (event: PointerEvent): void => {
    if (!owns(event.target) || figureAround(event.target) === null) return;
    if (held() || (event.buttons === 0 && onDrawing(event))) event.stopPropagation();
  };
  const handleMouse = (event: MouseEvent): void => {
    if (!owns(event.target) || !held()) return;
    // The default focuses the figure, which would start its keys.
    event.preventDefault();
    event.stopPropagation();
  };
  const handleCancel = (): void => { pressRef.current = null; };
  /** End the press with its click: the point, "pass" when the click is not a selection, or null outside figures. */
  const take = (event: MouseEvent): FigurePress | "pass" | null => {
    const press = pressRef.current;
    pressRef.current = null;
    const figure = figureAround(event.target);
    if (figure === null) return press === null ? null : "pass"; // Let go outside the figure it pressed.
    if (!onDrawing(event)) return "pass"; // Let go over a control beside the drawing.
    // A click with no press before it (a synthetic one) is read now.
    const point = press ?? figurePress(event, positionInHost);
    return point === null || point === "control" || point.element !== figure.element ? "pass" : point;
  };
  return { begin, handlePointer, handleMouse, handleCancel, take };
}
