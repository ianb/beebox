# Name history

On 2026-08-30, **Callback Box** was renamed **Bee Box**. The new name is easier
to read as ordinary words and keeps the product identity distinct from its
implementation vocabulary.

**The former name was entirely an early, internal development name. No public
release was ever made under it.** Retired names remain in git history; there is
no publicly released predecessor product and no compatibility promise.

The coordinated machine-name changes were:

| Before | After |
| --- | --- |
| `CallbackBox` / `callbackBox` | `BeeBox` / `beeBox` |
| `callback-box` | `beebox` |
| `cb` command | `bbx` command |
| `CB_*` and `CALLBACK_*` product variables | `BBX_*` variables |
| `.callback-box`, `.config/cb`, and related persisted paths | `.beebox`, `.config/beebox`, and corresponding Bee Box paths |
| `cb.ianbicking.org` | `beebox.run` |
| `ianb/callback-box` | `ianb/beebox` |

Repository documentation, issues, examples, and generated material use the
current vocabulary. This document is the sole in-tree explanation of the old
name; git history preserves the detailed pre-rename record. Nothing in the engine
reads or migrates state kept under the old names.
