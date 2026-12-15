# Moving a sketch into a figure directory

14 December 2026. These are the implementing agent's migration choices.

1. Make a directory, for example `garden/`. Move `garden-tea.ts` to
   `garden/figure.ts`. Move sibling images, pure `*-tea.ts` helpers and
   scripts with it. Fix relative imports. The purity lint matches the
   entry by basename and still matches helpers by suffix.
2. Replace standalone `params`, `keys`, `gestures` and hint exports with
   one literal declaration. Omitted `inputs` means an empty declaration.
   Here is a complete replacement for a drawing that responds to clicks.

   ```ts
   import type { DrawTools, InputsDecl, Msg } from "@ianb/dapple";

   export const inputs = { pointer: ["click"] } as const satisfies InputsDecl;
   export function init() { return 0; }
   export function update(n: number, msg: Msg<typeof inputs>) {
     return msg.phase === "click" ? n + 1 : n;
   }
   export function draw(d: DrawTools<typeof inputs>, n: number) {
     return d.circle(100, 100, 10 + n, { name: "bud", fill: "green" });
   }
   ```

   Use `UpdateTools<typeof inputs>` for tools. Declare `seed: true` for
   randomness, `clock: "date"` for `u.clock.date` and `motion: true` for
   `u.reducedMotion`. Decide what to draw with reduced motion. A param
   needs `notify: true` to send a message. Count clicks in the model.
   For continuous ticks declare `time: "always"`. For scheduled ticks
   declare `time: "request"` and export `wake` as in the
   [run migration](2026-12-14-migration-runs-and-wake.md).
3. Put the following sequence in `garden/inputs.json`. Untimed sequences
   have no tick numbers. A timed script can use tick numbers.

   ```json
   [{"type":"mousedown","x":100,"y":100},{"type":"mouseup","x":100,"y":100}]
   ```

4. Write the authored part of `garden/dapple.json`. For a former gallery
   piece, move its frame to the timed moment's inclusive `at` and its
   inputs path to `inputs`. For a still, omit `at` to play the whole
   sequence. Move `fill` and `page` under `hosts.gallery`.

   ```json
   {
     "title": "Garden",
     "description": "Click the green bud to make it grow.",
     "moments": { "open": { "inputs": "inputs.json" } },
     "preview": "open",
     "renderers": { "checked": ["svg", "gpu"] }
   }
   ```

5. From the repository root, refresh the generated fields and verify them.
   Installed projects use `pnpm dapple` in place of `pnpm cli`.

   ```sh
   pnpm cli manifest garden
   pnpm cli manifest garden --check
   pnpm cli run garden --moment open --out out
   pnpm cli page garden --out garden.html
   ```

   Inspect the images in `out/transcript.md`. The check renders each
   moment on each listed renderer. Review any unsupported SVG features
   before accepting their kinds in `renderers.accepted`. Choose
   `renderers.preferred` for the live default when needed. Pass both
   the imported module and manifest to the mount or React component.
   A host can override the renderer. See the [contract](../docs/contract.md).
