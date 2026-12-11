/**
 * The `_config/` entries of the box layout spec, spread into `BOX_LAYOUT` in
 * `core.ts`. They live here so that file stays within the size
 * limit; add a `_config/` directory here.
 */

import type { BoxLayoutEntry } from "../../../shared/box-layout-types.js";

export const CONFIG_LAYOUT = [
  // _config/ — configuration
  {
    boxDirsKey: "config",
    path: "_config",
    area: "config",
    description: "Box configuration — connectors, guides, schemas, procedures, schedules.",
    agentDescription: "Box configuration",
  },
  {
    path: "_config/interface",
    area: "config",
    description: "Canonical dashboard.card, settings.card, browse.card, questions.card, landmarks.card, history.card, inventory.card, and admin.card interface instruments. Keep their paths; the body holds source notes, not live UI state.",
  },
  {
    boxDirsKey: "connectors",
    path: "_config/connectors",
    area: "config",
    description:
      "Per-connector config: `<name>.json`. Connector credentials live in the machine secret " +
      "store (`docs/secrets.md`), not in the box; the connectors not yet moved there still keep " +
      "a gitignored `<name>.secret.json`, as do Google/Gmail OAuth token records. Sync state " +
      "lives separately, in `_bookkeeping/connectors/`.",
  },
  {
    boxDirsKey: "schemas",
    path: "_config/schemas",
    area: "config",
    description:
      "Legacy-location check only: schemas live at `src/schemas/` now. A `.ts` file left in " +
      "`_config/schemas/` is invisible to the loader — `findLegacySchemaFiles` flags it.",
  },
  {
    boxDirsKey: "procedures",
    path: "_config/procedures",
    area: "config",
    description: "Procedure cards (`*.procedure.card`). `bbx init` installs default templates.",
  },
  {
    boxDirsKey: "schedules",
    path: "_config/schedules",
    area: "config",
    description: "Scheduled-script cards (`*.scheduled-script.card`). Fresh `bbx init` boxes enable map refresh and procedure-run cleanup; other seeded schedules require opt-in.",
  },
  {
    boxDirsKey: "sources",
    path: "_config/sources",
    area: "config",
    description: "Source cards (`*.source.card`): websites read on a schedule.",
  },
] as const satisfies readonly BoxLayoutEntry[];
