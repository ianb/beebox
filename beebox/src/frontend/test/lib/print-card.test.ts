// Printing one card marks that card and its ancestors for the print CSS, so a
// chat workspace's transcript and other cards stay off the page, and clears
// the marks when printing ends. The QR code prints only when asked for. The
// card's Print control and Cmd-P in the workspace both mark this way.
// First, and bare: the happy-dom window must exist before the DOM is used.
import "../helpers/dom-globals.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { printCard, printForegroundCard } from "../../src/lib/print-card.js";

function marks() {
  return {
    scope: document.documentElement.dataset.printScope,
    target: [...document.querySelectorAll("[data-print-target]")].map((n) => n.id),
    path: [...document.querySelectorAll("[data-print-path]")].map((n) => n.id),
    qr: [...document.querySelectorAll("[data-print-qr]")].map((n) => n.id),
  };
}

void test("only the printed card and the elements around it are marked", async (t) => {
  document.body.innerHTML = '<main id="desk"><section id="transcript"></section><article id="soup"><p id="body"></p></article><article id="other"></article></main>';
  const seen: ReturnType<typeof marks>[] = [];
  window.print = () => { seen.push(marks()); };
  const soup = document.getElementById("soup");
  if (soup === null) return;
  printCard(soup, { qr: true });
  printCard(soup, { qr: false });
  // Off by default: the second print, without the box ticked, carries no QR mark.
  t.check(seen, [
    { scope: "card", target: ["soup"], path: ["desk"], qr: ["soup"] },
    { scope: "card", target: ["soup"], path: ["desk"], qr: [] },
  ]);
  window.dispatchEvent(new Event("afterprint"));
  t.check(marks(), { scope: undefined, target: [], path: [], qr: [] });
});

// Cmd-P in the chat workspace marks the card in front at `beforeprint`. A
// themed card prints its card surface; a plain file prints its tab panel.
void test("Cmd-P prints the card in front, or the panel of a plain file", async (t) => {
  document.body.innerHTML = '<main id="desk"><section id="transcript"></section>'
    + '<div id="themed-panel"><article id="surface" class="bbx-card-surface"></article></div>'
    + '<div id="plain-panel"><p id="text"></p></div>'
    + '<div hidden><div id="hidden-panel"><article class="bbx-card-surface"></article></div></div></main>';
  const seen: ReturnType<typeof marks>[] = [];
  for (const id of ["themed-panel", "plain-panel", "hidden-panel", "missing"]) {
    printForegroundCard(document.getElementById(id));
    seen.push(marks());
    window.dispatchEvent(new Event("afterprint"));
  }
  t.check(seen, [
    { scope: "card", target: ["surface"], path: ["desk", "themed-panel"], qr: [] },
    { scope: "card", target: ["plain-panel"], path: ["desk"], qr: [] },
    // A panel hidden mid-transition: the page prints as it is shown.
    { scope: undefined, target: [], path: [], qr: [] },
    { scope: undefined, target: [], path: [], qr: [] },
  ]);
});

// The Print control marks its card, then window.print() fires beforeprint;
// the card in front must not replace the one the person chose to print.
void test("A card's Print control keeps its card when beforeprint fires", async (t) => {
  document.body.innerHTML = '<main id="desk"><article id="chosen"></article><div id="front-panel"><article id="front" class="bbx-card-surface"></article></div></main>';
  const seen: ReturnType<typeof marks>[] = [];
  window.print = () => {
    printForegroundCard(document.getElementById("front-panel"));
    seen.push(marks());
  };
  const chosen = document.getElementById("chosen");
  if (chosen === null) return;
  printCard(chosen, { qr: false });
  window.dispatchEvent(new Event("afterprint"));
  t.check(seen, [{ scope: "card", target: ["chosen"], path: ["desk"], qr: [] }]);
});
