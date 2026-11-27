/**
 * Print one card. Marking the card and the elements that contain it lets the
 * print CSS (`html[data-print-scope="card"]` in card-themes.css) hide
 * everything else; the marks clear when printing ends. The card's Print
 * control marks its card; in the chat workspace, Cmd-P marks the card in
 * front (`printForegroundCard`). The footer's QR code prints only when the
 * person asked for it (`data-print-qr`).
 */

const TARGET = "data-print-target";
const PATH = "data-print-path";
const QR = "data-print-qr";

function clearMarks(): void {
  delete document.documentElement.dataset.printScope;
  for (const node of document.querySelectorAll(`[${TARGET}], [${PATH}]`)) {
    node.removeAttribute(TARGET);
    node.removeAttribute(PATH);
    node.removeAttribute(QR);
  }
}

function markCard(card: HTMLElement, options: { qr: boolean }): void {
  clearMarks();
  card.setAttribute(TARGET, "");
  card.toggleAttribute(QR, options.qr);
  for (let node = card.parentElement; node !== null && node !== document.body; node = node.parentElement) node.setAttribute(PATH, "");
  document.documentElement.dataset.printScope = "card";
  // Chrome and Safari block in print() until the dialog closes; Firefox
  // returns at once and fires afterprint later.
  window.addEventListener("afterprint", clearMarks, { once: true });
}

export function printCard(card: HTMLElement, options: { qr: boolean }): void {
  markCard(card, options);
  window.print();
}

/**
 * For `beforeprint`: print only the card in `panel` (a workspace tab panel),
 * unless a Print control already chose one or the panel is hidden. A themed card prints its card
 * surface; any other file prints the panel, which holds the file and no tabs.
 */
export function printForegroundCard(panel: HTMLElement | null): void {
  if (panel === null || document.documentElement.dataset.printScope !== undefined) return;
  // Mid-transition the panel can already be hidden; print the page as shown.
  if (panel.closest("[hidden]") !== null) return;
  markCard(panel.querySelector<HTMLElement>(".bbx-card-surface") ?? panel, { qr: false });
}
