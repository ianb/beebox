import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AnchoredLayer } from "./ui/AnchoredLayer";
import { ControlRing } from "./ui/ControlRing";
import { extractPointSelection, extractTextSelection, pointTarget, type AddSelectionInput, type ExtractedSelection } from "../lib/selection/position";
import { ownsSelection, pointIsVisible, registerCaptureRoot } from "../lib/selection/capture-roots";
import { onDrawing, type FigurePress } from "../lib/figure-point/press";
import { useFigurePress } from "../lib/figure-point/use-figure-press";
import { figureAround } from "../lib/figure-point/registry";

/** What a capture hands its source: quoted text, or a point in a figure, which names its own `ref`. */
export type CapturedSelection = ExtractedSelection & Partial<Pick<AddSelectionInput, "figure" | "save">> & { ref?: string | null };

const textCaptures = new Map<Element, { extract: (selection: Selection, container: Element) => ExtractedSelection | null; capture: (selection: ExtractedSelection) => void }>();
const pendingListeners = new Set<() => void>();
const pendingRoots = new Set<Element>();

/** Called by the top-bar button before its press can collapse a native desktop range. */
export function captureSelectedText(): boolean {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return false;
  const range = selection.getRangeAt(0);
  for (const [container, handler] of textCaptures) {
    if (!container.isConnected || !ownsSelection(container, range.startContainer) || !ownsSelection(container, range.endContainer)) continue;
    if ([...textCaptures.keys()].some((other) => other !== container && container.contains(other) && range.intersectsNode(other))) return false;
    const extracted = handler.extract(selection, container);
    if (extracted === null) return false;
    handler.capture(extracted);
    selection.removeAllRanges();
    return true;
  }
  return false;
}

interface FloatingButton {
  left: number;
  top: number;
  text: string;
  position: string;
}

interface PendingPoint {
  element: Element; text: string; position: string;
  /** Where the confirmation button goes, from the element's top left corner. */
  offsetX: number; offsetY: number;
  /** A point in a figure, as it was at the press: the figure may have moved on. */
  press?: FigurePress;
}

interface SelectionCaptureProps {
  /** What this capture shows: a box path with a leading "/", or null for the chat transcript. */
  source: string | null;
  onCapture: (selection: CapturedSelection) => void;
  /** Each source supplies its own locator while sharing point geometry. */
  extractPoint?: (target: Element, container: Element) => ExtractedSelection | null;
  extractText?: (selection: Selection, container: Element) => ExtractedSelection | null;
  children: ReactNode;
  className?: string;
  /** A click attaches a block; a touch tap previews it for confirmation. */
  pointMode?: boolean;
  onExitPointMode?: () => void;
  /** Forwarded to the wrapper, so the wrapper itself can be the `bbx chat ui` scan boundary. */
  "data-bbx-scan"?: "exclude";
}

/** Whether a held point can still be attached: its element shows, and, for quoted content, still says the same. */
function pointStands(point: PendingPoint, a: { container: Element; extractPoint: (target: Element, container: Element) => ExtractedSelection | null }): boolean {
  if (!a.container.contains(point.element) || !pointIsVisible(point.element)) return false;
  if (point.press !== undefined) return true;
  const current = a.extractPoint(point.element, a.container);
  return current?.text === point.text && current.position === point.position;
}

function usePointSelection({ containerRef, pointMode, onExitPointMode, setButton, onCapture, extractPoint }: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  pointMode: boolean;
  onExitPointMode: (() => void) | undefined;
  setButton: React.Dispatch<React.SetStateAction<FloatingButton | null>>;
  onCapture: SelectionCaptureProps["onCapture"];
  extractPoint: NonNullable<SelectionCaptureProps["extractPoint"]>;
}) {
  const [point, setPoint] = useState<PendingPoint | null>(null);
  const [hovered, setHovered] = useState<Element | null>(null);
  const [outline, setOutline] = useState<DOMRect | null>(null);
  const pointerTypeRef = useRef<string | null>(null);
  const figurePointer = useFigurePress({ containerRef, pointMode });

  const choosePoint = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!pointMode) return;
    const needsConfirmation = pointerTypeRef.current === "touch";
    pointerTypeRef.current = null;
    if (event.target instanceof Element && event.target.closest("#bbx-selection-add") !== null) return;
    const container = containerRef.current;
    if (container === null || !(event.target instanceof Node) || !ownsSelection(container, event.target)) return;
    const press = figurePointer.take(event);
    if (press === "pass") return;
    event.preventDefault();
    event.stopPropagation();
    for (const cancel of pendingListeners) cancel();
    const target = press?.element ?? pointTarget(event.target, container);
    const extracted = press?.selection ?? (target === null ? null : extractPoint(target, container));
    if (target === null || extracted === null) {
      setPoint(null);
      setButton(null);
      return;
    }
    window.getSelection()?.removeAllRanges();
    if (!needsConfirmation) {
      onCapture(extracted);
      onExitPointMode?.();
      setPoint(null);
      setHovered(null);
      setOutline(null);
      setButton(null);
      return;
    }
    const rect = target.getBoundingClientRect();
    const offsetY = event.clientY - rect.top;
    const offsetX = press === null ? rect.width : event.clientX - rect.left;
    setPoint({ element: target, text: extracted.text, position: extracted.position, offsetX, offsetY, ...(press === null ? {} : { press }) });
    setHovered(null);
    setButton({ left: rect.left + offsetX, top: event.clientY, text: extracted.text, position: extracted.position });
  };

  const syncPoint = useCallback(() => {
    const container = containerRef.current;
    if (container === null) return;
    const target = hovered ?? point?.element ?? null;
    const rect = target !== null && container.contains(target) && pointIsVisible(target) ? target.getBoundingClientRect() : null;
    setOutline(rect !== null && rect.width > 0 && rect.height > 0 ? rect : null);
    if (point !== null) {
      if (!pointStands(point, { container, extractPoint })) {
        setPoint(null);
        setButton(null);
        return;
      }
      const pointRect = point.element.getBoundingClientRect();
      setButton({ left: pointRect.left + point.offsetX, top: pointRect.top + point.offsetY, text: point.text, position: point.position });
    }
  }, [containerRef, hovered, point, setButton, extractPoint]);

  useEffect(() => {
    if (pointMode) {
      setButton(null);
      window.getSelection()?.removeAllRanges();
    } else {
      setPoint(null);
      setHovered(null);
      setOutline(null);
      setButton(null);
    }
  }, [pointMode, setButton]);

  useEffect(() => {
    if (pointMode) syncPoint();
  }, [pointMode, syncPoint]);

  useEffect(() => {
    const container = containerRef.current;
    if (point === null || container === null) return;
    pendingRoots.add(container);
    return () => { pendingRoots.delete(container); };
  }, [containerRef, point]);

  useEffect(() => {
    if (point === null) return;
    const observer = new MutationObserver(syncPoint);
    // A figure redraws all the time, and its point does not depend on what it shows now.
    if (point.press === undefined) observer.observe(point.element, { subtree: true, childList: true, characterData: true });
    for (let element: Element | null = point.element; element !== null; element = element.parentElement) {
      observer.observe(element, { attributes: true, attributeFilter: ["hidden", "inert", "aria-hidden", "style", "class"] });
    }
    return () => observer.disconnect();
  }, [point, syncPoint]);

  useEffect(() => {
    if (!pointMode) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (pendingRoots.size > 0) {
        for (const cancel of pendingListeners) cancel();
      } else {
        onExitPointMode?.();
      }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [pointMode, point, onExitPointMode, setButton]);
  return { point, setPoint, hovered, setHovered, outline, setOutline, syncPoint, choosePoint, pointerTypeRef, figurePointer };
}

export function SelectionCapture({ source, onCapture, extractPoint: extractPointProp, extractText: extractTextProp, children, className, pointMode: pointModeProp, onExitPointMode, "data-bbx-scan": scan }: SelectionCaptureProps) {
  const pointMode = pointModeProp === true;
  const extractPoint = extractPointProp ?? extractPointSelection;
  const extractText = extractTextProp ?? extractTextSelection;
  const containerRef = useRef<HTMLDivElement>(null);
  const [button, setButton] = useState<FloatingButton | null>(null);
  const { point, setPoint, setHovered, outline, setOutline, syncPoint, choosePoint, pointerTypeRef, figurePointer } = usePointSelection({ containerRef, pointMode, onExitPointMode, setButton, onCapture, extractPoint });

  useEffect(() => {
    const cancel = () => { setPoint(null); setHovered(null); setOutline(null); setButton(null); };
    pendingListeners.add(cancel);
    return () => { pendingListeners.delete(cancel); };
  }, [setPoint, setHovered, setOutline]);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    return registerCaptureRoot(container, source);
  }, [source]);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    textCaptures.set(container, { extract: extractText, capture: onCapture });
    return () => { textCaptures.delete(container); };
  }, [extractText, onCapture]);

  useEffect(() => {
    let frame = 0;
    const reposition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(syncPoint);
    };
    // Scroll does not bubble: capture catches scrolling in either pane as
    // well as the document. Remeasure the range, not the old button position.
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [syncPoint]);

  const handleClick = useCallback(() => {
    if (!pointMode || button === null) return;
    const container = containerRef.current;
    if (point === null || container === null || !pointStands(point, { container, extractPoint })) {
      setButton(null); setPoint(null);
      return;
    }
    onCapture(point.press?.selection ?? { text: button.text, position: button.position });
    onExitPointMode?.();
    setButton(null);
    setPoint(null);
    setOutline(null);
    const selection = window.getSelection();
    if (selection !== null) {
      selection.removeAllRanges();
    }
  }, [button, onCapture, onExitPointMode, point, pointMode, extractPoint, setPoint, setOutline]);

  return (
    <div
      ref={containerRef}
      className={className}
      data-bbx-scan={scan}
      // This wrapper carries no semantics of its own — it's instrumentation
      // over arbitrary `children` content, not a widget — so `role="none"`
      // is accurate, not a workaround: it has no accessible role to strip.
      role="none"
      style={pointMode ? { userSelect: "none" } : undefined}
      onClickCapture={choosePoint}
      onPointerDownCapture={(event) => {
        pointerTypeRef.current = event.pointerType;
        figurePointer.begin(event);
      }}
      onPointerUpCapture={figurePointer.handlePointer}
      onPointerCancelCapture={figurePointer.handleCancel}
      onMouseDownCapture={figurePointer.handleMouse}
      onMouseUpCapture={figurePointer.handleMouse}
      onTouchStartCapture={() => { pointerTypeRef.current = "touch"; }}
      onContextMenuCapture={(event) => {
        const container = containerRef.current;
        if (pointMode && container !== null && event.target instanceof Node && ownsSelection(container, event.target)) event.preventDefault();
      }}
      onPointerMoveCapture={(event) => {
        figurePointer.handlePointer(event);
        if (!pointMode || event.pointerType !== "mouse") return;
        if (event.target instanceof Element && event.target.closest("#bbx-selection-add") !== null) {
          setHovered(null);
          return;
        }
        const container = containerRef.current;
        if (container === null || !(event.target instanceof Node) || !ownsSelection(container, event.target)) {
          setHovered(null);
          return;
        }
        const figure = figureAround(event.target);
        if (figure !== null) {
          setHovered(onDrawing(event) ? figure.element : null);
          return;
        }
        const target = pointTarget(event.target, container);
        setHovered(target !== null && extractPoint(target, container) !== null ? target : null);
      }}
      onPointerLeave={() => { if (pointMode) setHovered(null); }}
    >
      {children}
      {pointMode && outline !== null ? (
        <ControlRing target={outline} tone="subtle" />
      ) : null}
      {button === null ? null : (
        // Beside the block, at the tap's height, kept inside the visible viewport.
        <AnchoredLayer at={{ x: button.left + 6, y: button.top - 6 }}>
          <button
            id="bbx-selection-add"
            type="button"
            aria-label="Add selection to message"
            title="Add selection to message"
            // Keep confirmation interaction inside this capture.
            onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={handleClick}
            className="bbx-system-control flex items-center justify-center w-11 h-11 rounded-full bg-accent text-white shadow-md hover:bg-accent-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </AnchoredLayer>
      )}
    </div>
  );
}
