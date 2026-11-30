---
title: "The box browser cannot draw canvas-loop figures, so a box agent cannot check a figure as a person sees it"
workstream: canvas-brushes
area: figures
labels: [production, canvas-loop]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
resolution: wontfix
---

**Closed (wontfix, 2026-11-29):** Boxholder decision 2026-11-29: document that the box browser cannot check canvas-loop figures instead of making it draw them. The SwiftShader flags are reverted; the figure card instructions say so.

A box agent that opens a figure view with `bbx browser open` sees "This figure can't draw on this device: This browser has WebGPU turned off, or has no graphics hardware it can use for it." The agent cannot check the parts a headless render does not cover: HTML-layer buttons, full screen, and real window sizes. The message comes from the `no-webgpu` / `no-adapter` handling in `beebox/src/frontend/src/lib/figure-canvas-loop.ts:171-189`.

A headless `bbx figure run` on the same production server does render. It uses Dawn (the `webgpu` package) with a software adapter; `canvas-loop/README.md:28-31` names Mesa's lavapipe as the Linux software driver, and `beebox/src/scripts/dawn-probe.ts` probes for an adapter. So a software WebGPU adapter may also be possible for the box browser. This is unverified.

## Where the browser launches

The box browser is agent-browser driving headless Chrome (`beebox/src/core/browser/session.ts:40-47`). The only Chrome flag the box sets is `AGENT_BROWSER_ARGS: "--mute-audio"` (`beebox/src/core/browser/host-process/agent-browser.ts:68`). It sets no GPU, ANGLE, Vulkan, or WebGPU flags. The executable is the unit-host browser or an explicit override (`beebox/src/core/browser/install.ts:22-46`). The host also runs a sandbox launcher (`beebox/src/core/browser/host/sandbox-check.ts`, `host/namespace.ts`) that a GPU flag change must not weaken.

## Open questions

- Does the installed Chrome build expose WebGPU headless with a software Vulkan driver (SwiftShader or lavapipe) on the production host? Which flags does that need (for example `--enable-unsafe-webgpu`, `--use-angle=swiftshader`, `--enable-features=Vulkan`)?
- Does a software adapter fit the box's memory limit? See [the headless render memory issue](../../bugs/2026-11-28-headless-figure-run-has-no-memory-cap.md): a headless map render already peaks near 1 GB.
- Alternative: give the box agent a screenshot path that does not need the browser to draw, such as the headless render plus an HTML-layer check.

## Status 2026-11-29

Code done in 9d518d970: SwiftShader WebGPU flags on the unit host only. Not yet verified in the box browser on production; leave open until it is.

## Production check (2026-11-29, after the 62a64c0a0 deploy)

- The box browser's Chrome now runs with `--use-webgpu-adapter=swiftshader`. A large map figure no longer says WebGPU is off. It now fails with "The GPU device was lost (A valid external Instance reference no longer exists.)", logged by canvas-loop as a device loss with reason `unknown`. The GPU process stayed up (about 190 MB resident).
- In a plain headless Chrome with the same flags, a device is created and a clear-and-readback pass returns the right pixel; the adapter reports `float32-blendable`.
- The canvas-loop `<SketchFigure>` demo page (`dev/canvas-loop.html`), loaded in that headless Chrome with `--virtual-time-budget`, advances frames but its canvas is black. Virtual time may not wait for GPU work, so this is not yet evidence of a rendering failure.
- Cause, from Chrome's log (`--enable-logging=stderr`) running the demo in real time: `shared_image_factory.cc: Could not find SharedImageBackingFactory ... usage: ...WebgpuSwapChainTexture... debug_label: WebGPUSwapBufferProvider`. The SwiftShader adapter draws, but Chrome has no shared-image backing to present a WebGPU canvas, so the device is destroyed at the first present. Adding `--use-angle=swiftshader --use-gl=angle` or `--use-angle=swiftshader-webgl` does not change it.
- With `--enable-features=Vulkan --use-vulkan=swiftshader --use-angle=swiftshader` the error and the device loss are gone, but the demo stayed at frame 0 after 10 s (an earlier probe with Vulkan flags never resolved `requestAdapter` within 40 s). Unresolved.
- Options: find a flag set that gives a presentable software WebGPU canvas; or have canvas-loop fall back, when presentation fails, to rendering offscreen and copying to a 2D canvas (it already reads frames back for headless capture); or give box agents a screenshot path through the headless renderer.
