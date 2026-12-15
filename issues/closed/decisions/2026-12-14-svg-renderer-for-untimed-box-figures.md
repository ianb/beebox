---
title: "Box figures that declare no time: draw with SVG, as dapple would, or keep the GPU"
workstream: dapple-migration
needs: [decision]
area: beebox
labels: [dapple]
filed-by: agent
discovered-by: agent
discovered-in: worktree-dapple-migration — updating to the December 2026 dapple
design: ../../../beebox/docs/implemented-plans/dapple-december-migration.md
resolution: implemented
---

**Closed (implemented, 2026-12-14):** The boxholder decided on 14 December 2026: untimed figures default to SVG, and a figure that needs the GPU says so in its manifest. The mount wrapper passes a renderer only when dapple.json names renderers.preferred.

dapple now draws a figure that declares no time with live SVG in the browser, and retries on the GPU when the first drawing uses something SVG cannot draw. Bee Box overrides this: the mount wrapper passes `renderer: "gpu"` unless the figure's `dapple.json` says `"renderers": { "preferred": "svg" }` (`beebox/src/frontend/src/lib/figure-dapple.ts`).

The override was chosen during the migration because its acceptance rule compared GPU frames only, dapple's SVG omits some effects and brushwork, and the choice between the two is made on the first drawing alone, so a later state can reach something SVG does not draw.

What SVG would give: a still or click-only figure works on a device without WebGPU, where today the reader sees "This figure can't draw on this device". About half of the courseware box's figures declare no time.

What is not known: how the migrated figures look in SVG (no comparison was made), and whether any of them reaches an unsupported feature after its first drawing. `dapple manifest --check` with `renderers.checked: ["svg"]` reports unsupported features per moment in a dapple checkout; Bee Box has no equivalent command.

A manifest already lets one figure opt in, so the decision is only about the default.
