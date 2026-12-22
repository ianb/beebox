/**
 * The mounted selection captures and what each one shows. Captures nest (a card
 * embedded in a chat message sits inside the transcript's capture), and the
 * innermost root containing a node owns it, so exactly one source answers.
 */
import { positionAt, transcriptPositionAt } from "./position";

// Each root maps to its source: a box path, or null for the chat transcript.
const captureRoots = new WeakMap<Element, string | null>();

export function registerCaptureRoot(container: Element, source: string | null): () => void {
  captureRoots.set(container, source);
  return () => { captureRoots.delete(container); };
}

export function ownsSelection(container: Element, node: Node): boolean {
  let el: Element | null = node instanceof Element ? node : node.parentElement;
  while (el !== null && el !== container) {
    if (captureRoots.has(el)) return false;
    el = el.parentElement;
  }
  return el === container;
}

/** Where `element` sits in the source `host`, worded by the capture around it that shows that source; "" when none does. */
export function positionInHost(element: Element, host: string | null): string {
  for (let el = element.parentElement; el !== null; el = el.parentElement) {
    if (captureRoots.has(el) && captureRoots.get(el) === host) return host === null ? transcriptPositionAt(element, el) : positionAt(element, el);
  }
  return "";
}

export function pointIsVisible(target: Element): boolean {
  if (target.closest("[hidden], [inert], [aria-hidden='true']") !== null) return false;
  const targetStyle = window.getComputedStyle(target);
  if (targetStyle.display === "none" || targetStyle.visibility === "hidden") return false;
  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  let left = 0;
  let top = 0;
  let right = window.innerWidth;
  let bottom = window.innerHeight;
  for (let ancestor = target.parentElement; ancestor !== null; ancestor = ancestor.parentElement) {
    const style = window.getComputedStyle(ancestor);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) {
      const bounds = ancestor.getBoundingClientRect();
      left = Math.max(left, bounds.left);
      top = Math.max(top, bounds.top);
      right = Math.min(right, bounds.right);
      bottom = Math.min(bottom, bounds.bottom);
    }
  }
  return rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top;
}
