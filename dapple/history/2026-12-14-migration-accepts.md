# Moving to `accepts` and pointer `"up"` (14 December 2026)

On 14 December 2026 Claude asked “Should I rename `hold` to `"up"` and the
`inputs` export to `accepts`…?” The owner answered “OK sure”.
See the [vocabulary retest](2026-12-14-vocabulary-retest/README.md).

## Moving a figure

| Old | New |
| --- | --- |
| `export const inputs` | `export const accepts` |
| `InputsDecl` | `AcceptsDecl` |
| `Msg<typeof inputs>` | `Msg<typeof accepts>` |
| `UpdateTools<typeof inputs>` | `UpdateTools<typeof accepts>` |
| `DrawTools<typeof inputs>` | `DrawTools<typeof accepts>` |
| `inputs.params` | `accepts.params` |
| Top-level `inputs` in `dapple.json` | Top-level `accepts` |
| `mount.inputs` | `mount.accepts` |
| `pointer: ["hold"]` | `pointer: ["down", "up"]` |

```ts
import type { AcceptsDecl } from "@ianb/dapple";

export const accepts = {
  pointer: ["down", "up"],
} as const satisfies AcceptsDecl;
```

`accepts` declares the inputs a figure accepts; it receives no others.
An empty or omitted declaration means a still figure.

Remove the old top-level `inputs` field from `dapple.json`, then run
`pnpm cli manifest <figure-dir>` to regenerate the declaration and digest.
Keep each moment’s `inputs` field. It names the inputs file. Scripted inputs,
`inputs.json`, `*-inputs.json`, `--inputs` and shader `inputs` are unchanged.

## Pointer behavior

Astra’s implementation allows `["up"]` alone for release only. A press on
the canvas is tracked until release, even outside the canvas. Cancellation
still delivers `up` with `cancelled: true`. Script just a `mouseup` for
`["up"]`, or a `mousedown` and a `mouseup` for `["down", "up"]`.

`["drag"]` includes press, moves while pressed and release. Astra kept the
existing rule against redundant declarations, so adding `"down"` or `"up"`
to `"drag"` is an error. `"click"` still requires a completed activation.
Add `"hover"` to any of these for moves and leaves.
