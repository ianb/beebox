---
title: "The box browser cannot draw canvas-loop figures, so a box agent cannot check a figure as a person sees it"
workstream: unattached
area: figures
labels: [production, canvas-loop]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
---

A box agent that opens a figure view with `bbx browser open` sees "This figure can't draw on this device: This browser has WebGPU turned off, or has no graphics hardware it can use for it." The agent cannot check the parts a headless render does not cover: HTML-layer buttons, full screen, and real window sizes. The message comes from the `no-webgpu` / `no-adapter` handling in `beebox/src/frontend/src/lib/figure-canvas-loop.ts:171-189`.

A headless `bbx figure run` on the same production server does render. It uses Dawn (the `webgpu` package) with a software adapter; `canvas-loop/README.md:28-31` names Mesa's lavapipe as the Linux software driver, and `beebox/src/scripts/dawn-probe.ts` probes for an adapter. So a software WebGPU adapter may also be possible for the box browser. This is unverified.

## Where the browser launches

The box browser is agent-browser driving headless Chrome (`beebox/src/core/browser/session.ts:40-47`). The only Chrome flag the box sets is `AGENT_BROWSER_ARGS: "--mute-audio"` (`beebox/src/core/browser/host-process/agent-browser.ts:68`). It sets no GPU, ANGLE, Vulkan, or WebGPU flags. The executable is the unit-host browser or an explicit override (`beebox/src/core/browser/install.ts:22-46`). The host also runs a sandbox launcher (`beebox/src/core/browser/host/sandbox-check.ts`, `host/namespace.ts`) that a GPU flag change must not weaken.

## Open questions

- Does the installed Chrome build expose WebGPU headless with a software Vulkan driver (SwiftShader or lavapipe) on the production host? Which flags does that need (for example `--enable-unsafe-webgpu`, `--use-angle=swiftshader`, `--enable-features=Vulkan`)?
- Does a software adapter fit the box's memory limit? See [the headless render memory issue](../bugs/2026-11-28-headless-figure-run-has-no-memory-cap.md): a headless map render already peaks near 1 GB.
- Alternative: give the box agent a screenshot path that does not need the browser to draw, such as the headless render plus an HTML-layer check.

## Status 2026-11-29

Code done in 9d518d970: SwiftShader WebGPU flags on the unit host only. Not yet verified in the box browser on production; leave open until it is.
