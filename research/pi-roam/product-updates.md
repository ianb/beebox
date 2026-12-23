# Pi Roam: how the product updates itself

Read at `24110871c`. `R/` is `apps/roam/`, `M/` is `apps/roam-mac/`. See
[README](README.md) for the claim marks.

## Delivery

| Install | How it updates | Check | Running server |
|---|---|---|---|
| Mac app | Sparkle: checks every 4 hours, installs on quit or "Restart to Update" **[code]** `M/App/Info.plist` | Signed feed and archive | Keeps running the old version |
| Windows app | The Windows package manager, from a feed **[code]** `apps/roam-windows/Pi/Updater.cs` | Package signature | Not involved; the app has no server |
| `install.sh` | Run it again, or `--upgrade` | SHA-256 from a manifest, no signature | Asks whether to restart now; without a terminal it only says to |
| npm | By hand | npm provenance | Until restarted |

The Mac case is subtle. The relaunched app asks whether a server answers, and
if so attaches without comparing versions **[code]**
`M/PiKit/Sources/Pi/LocalPiState.swift:166-175`. The Mac README says the server
moves to the new version at the next launch (`M/README.md:475-476`). By the
code, that is true only if the server stopped in between.

A restart does not lose agent runs. Workers resume through Durable, and an
unsafe tool call that was cut off returns `interrupted` instead of running
twice **[docs]** `R/docs/harness.md:325-327`.

## When the new version does not start

There is no automatic way back.

- The supervisor retries the same code, then gives up.
- The Mac app shows "Pi didn't start.", the reason, **Try Again** and **Show
  Log** **[code]** `M/PiKit/Sources/Window/WindowCover.swift:120-133`.
- Older copies do stay on disk. The Mac app keeps its hashed copies, and
  `install.sh` keeps a `previous` link. I found nothing in the product that
  starts one.

## Stored data

Every table, document and kind has a version and forward migrations. They run
when the object is first used, not all at the start **[docs]** `R/docs/data.md`.

- **Newer data refuses older code** **[code]**
  `packages/chord/src/store/table-history.ts:69`. Starting the previous build
  would therefore fail on any table that migrated.
- **A migration that throws** leaves the table half done, because rows commit
  in groups of 100. The fix is a corrected migration at the same version.
- **No snapshot is made first.** The docs say "Pi Roam has no rollback" and
  name an automatic restore point as unbuilt (`R/docs/data.md:136-141`).

The same rules bind plugins. An agent that ships a bad data change to its own
plugin can only go forward.

## User plugins after an update

- **There is nothing to merge.** User plugins live outside the product and
  import a versioned API, `@earendil-works/pi-roam/v1`. The loader is built to
  serve several API versions at once
  **[docs]** `packages/chord/src/node/plugins/README.md`; Roam has only v1.
- **Version ranges bind at install, not after.** npm chooses only versions that
  admit this Roam. After Roam updates, a plugin outside its range is flagged but
  still loads **[code]** `R/src/plugin-sources/plugin-sources.ts:552-564`.
- **Plugins are built from source at each start.** One that no longer builds is
  left out and logged.

To change a built-in, a person has three supported ways: replace one of its
page components through a named slot, turn the plugin off, or copy it under a
new name. A copy receives no later fixes **[inferred]**. Roam has no feature
that merges upstream changes into local ones. The developer docs' answer is a
git checkout and `git pull --rebase` (`R/docs/developing.md`).

## Releases

Mac and Windows builds publish from `main` after CI passes, by manual dispatch.
The nightly schedules are commented out **[code]**
`.github/workflows/pi-roam-mac-release.yml:57-62`. I found no telemetry or crash
reporting to the vendor in Roam's own code.
