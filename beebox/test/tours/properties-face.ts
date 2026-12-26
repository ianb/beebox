/**
 * Bounded waits for the card's Properties face. The face renders a moment after
 * the click that opens it, and tour steps follow each other faster than that.
 * A wait that runs out does not throw or record anything: the expectation after
 * it still fails, so a face that never renders stays a finding.
 */

import type { TourContext } from "./tour-lib/registry.js";

const WAIT_MS = 5000;

/** Wait until the Appearance section of the Properties face is on the page. */
export async function waitForAppearance(t: TourContext): Promise<void> {
  await t.eval(`(async () => {
    const deadline = performance.now() + ${WAIT_MS};
    while (!document.querySelector("[data-card-section=appearance] details") && performance.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 50));
  })()`);
}

/** Open Appearance's "Change". It is a closed <summary>, which has no button role to click by. */
export async function openAppearanceChange(t: TourContext): Promise<void> {
  await waitForAppearance(t);
  await t.eval('document.querySelector("[data-card-section=appearance] details")?.setAttribute("open", "")');
}

/** Wait until the card has turned from Properties back to its front. */
export async function waitForCardFront(t: TourContext): Promise<void> {
  await t.eval(`(async () => {
    const deadline = performance.now() + ${WAIT_MS};
    const isBack = () => [...document.querySelectorAll("button")].some((item) =>
      (item.getAttribute("aria-label") ?? item.textContent.trim()) === "Back to card");
    while (isBack() && performance.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 50));
  })()`);
}

/** Bring a button into view and wait until it holds still, so the click that follows finds it on screen. */
export async function settleButton(t: TourContext, name: string): Promise<void> {
  await t.eval(`(async () => {
    const deadline = performance.now() + ${WAIT_MS};
    let last = null;
    let still = 0;
    while (still < 4 && performance.now() < deadline) {
      const button = [...document.querySelectorAll("button")].find((item) =>
        (item.getAttribute("aria-label") ?? item.textContent.trim()) === ${JSON.stringify(name)});
      button?.scrollIntoView({ block: "center", behavior: "instant" });
      const top = button && !button.disabled ? button.getBoundingClientRect().top : null;
      still = top !== null && top === last ? still + 1 : 0;
      last = top;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  })()`);
}
