/** Renderer for a source card: its text and the state of its store. */

import type { RendererEntry } from "../file-type-registry";
import { lazyComponent } from "../lib/lazy-component";

export const sourceCardRenderer: RendererEntry = {
  selector: { type: "source" },
  renderer: { name: "Source", Component: lazyComponent(() => import("../components/SourceCardView/view"), (m) => m.SourceCardView), priority: 100 },
};
