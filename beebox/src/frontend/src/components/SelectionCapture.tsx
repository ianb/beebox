import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ControlRing } from "./ui/ControlRing";
import { extractPointSelection, extractTextSelection, pointTarget, type AddSelectionInput, type ExtractedSelection } from "../lib/selection/position";
import { ownsSelection, pointIsVisible, registerCaptureRoot } from "../lib/selection/capture-roots";
import { onDrawing } from "../lib/figure-point/press";
import { useFigurePress } from "../lib/figure-point/use-figure-press";
import { figureAround } from "../lib/figure-point/registry";

/** What a capture hands its source: quoted text, or a point in a figure, which names its own `ref`. */
export type CapturedSelection = ExtractedSelection & Partial<Pick<AddSelectionInput, "figure" | "save">> & { ref?: string | null };

const textCaptures = new Map<Element, { extract: (selection: Selection, container: Element) => ExtractedSelection | null; capture: (selection: ExtractedSelection) => void }>();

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

interface SelectionCaptureProps {
  /** What this capture shows: a box path with a leading "/", or null for the chat transcript. */
  source: string | null;
  onCapture: (selection: CapturedSelection) => void;
  /** Each source supplies its own locator while sharing point geometry. */
  extractPoint?: (target: Element, container: Element) => ExtractedSelection | null;
  extractText?: (selection: Selection, container: Element) => ExtractedSelection | null;
  children: ReactNode;
  className?: string;
  /** A click or tap attaches what it lands on. */
  pointMode?: boolean;
  onExitPointMode?: () => void;
  /** Forwarded to the wrapper, so the wrapper itself can be the `bbx chat ui` scan boundary. */
  "data-bbx-scan"?: "exclude";
}

function usePointSelection({ containerRef, pointMode, onExitPointMode, onCapture, extractPoint }: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  pointMode: boolean;
  onExitPointMode: (() => void) | undefined;
  onCapture: SelectionCaptureProps["onCapture"];
  extractPoint: NonNullable<SelectionCaptureProps["extractPoint"]>;
}) {
  const [hovered, setHovered] = useState<Element | null>(null);
  const [outline, setOutline] = useState<DOMRect | null>(null);
  const figurePointer = useFigurePress({ containerRef, pointMode });

  const choosePoint = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!pointMode) return;
    const container = containerRef.current;
    if (container === null || !(event.target instanceof Node) || !ownsSelection(container, event.target)) return;
    const press = figurePointer.take(event);
    if (press === "pass") return;
    event.preventDefault();
    event.stopPropagation();
    const target = press?.element ?? pointTarget(event.target, container);
    const extracted = press?.selection ?? (target === null ? null : extractPoint(target, container));
    if (extracted === null) return;
    window.getSelection()?.removeAllRanges();
    onCapture(extracted);
    onExitPointMode?.();
  };

  const syncOutline = useCallback(() => {
    const container = containerRef.current;
    if (container === null) return;
    const rect = hovered !== null && container.contains(hovered) && pointIsVisible(hovered) ? hovered.getBoundingClientRect() : null;
    setOutline(rect !== null && rect.width > 0 && rect.height > 0 ? rect : null);
  }, [containerRef, hovered]);

  useEffect(() => {
    if (pointMode) {
      window.getSelection()?.removeAllRanges();
    } else {
      setHovered(null);
      setOutline(null);
    }
  }, [pointMode]);

  useEffect(() => {
    if (pointMode) syncOutline();
  }, [pointMode, syncOutline]);

  useEffect(() => {
    if (!pointMode) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onExitPointMode?.();
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [pointMode, onExitPointMode]);
  return { setHovered, outline, syncOutline, choosePoint, figurePointer };
}

export function SelectionCapture({ source, onCapture, extractPoint: extractPointProp, extractText: extractTextProp, children, className, pointMode: pointModeProp, onExitPointMode, "data-bbx-scan": scan }: SelectionCaptureProps) {
  const pointMode = pointModeProp === true;
  const extractPoint = extractPointProp ?? extractPointSelection;
  const extractText = extractTextProp ?? extractTextSelection;
  const containerRef = useRef<HTMLDivElement>(null);
  const { setHovered, outline, syncOutline, choosePoint, figurePointer } = usePointSelection({ containerRef, pointMode, onExitPointMode, onCapture, extractPoint });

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
      frame = requestAnimationFrame(syncOutline);
    };
    // Scroll does not bubble: capture catches scrolling in either pane as
    // well as the document.
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [syncOutline]);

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
      onPointerDownCapture={(event) => { figurePointer.begin(event); }}
      onPointerUpCapture={figurePointer.handlePointer}
      onPointerCancelCapture={figurePointer.handleCancel}
      onMouseDownCapture={figurePointer.handleMouse}
      onMouseUpCapture={figurePointer.handleMouse}
      onContextMenuCapture={(event) => {
        const container = containerRef.current;
        if (pointMode && container !== null && event.target instanceof Node && ownsSelection(container, event.target)) event.preventDefault();
      }}
      onPointerMoveCapture={(event) => {
        figurePointer.handlePointer(event);
        if (!pointMode || event.pointerType !== "mouse") return;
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
    </div>
  );
}
