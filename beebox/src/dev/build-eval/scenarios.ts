/** The build eval scenarios, one per file in `scenarios/`. */

import { defineRegistry } from "../../shared/registry.js";
import type { Scenario } from "./scenario.js";
import { campsite } from "./scenarios/campsite.js";
import { clinic } from "./scenarios/clinic.js";
import { permits } from "./scenarios/permits.js";

export const SCENARIOS = defineRegistry<Scenario>({
  directory: "./scenarios",
  key: (scenario) => scenario.name,
  ordered: false,
  members: [campsite, clinic, permits],
});
