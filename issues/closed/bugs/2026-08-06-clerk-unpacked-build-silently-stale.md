---
title: "Loaded Bee Box Clerk build can silently lag behind source"
workstream: bug-burn-down
area: clerk
filed-by: agent
discovered-in: worktree-tab-organizer-clerk — testing tab organizer handoff
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The popup says when a newer build is on disk and offers Reload Clerk. A failed background build is still only in the build log.

Bee Box Clerk is loaded from the generated `beebox-clerk/dist/chrome-mv3/`
directory. A Clerk source change can land without rebuilding that directory.
Chrome's Reload action then reloads the old generated files and gives no clear
warning that the source and extension differ.

This caused a real behavior fix to appear ineffective. The source selected a
newly enabled box, but the loaded bundle still preserved the prior selection.
Repeated tab shares went to the wrong enabled box until someone compared the
compiled function and build time with the source commit.

The correct solution is not yet clear. Possibilities include rebuilding Clerk
when relevant changes land on `main`, using WXT development mode for the loaded
copy, and showing a source revision or stronger build identity in the popup.
Chrome may still require an explicit extension reload after generated files
change, so build freshness and runtime freshness need separate signals.

## Audit 2026-10-22

Part of the first option already exists: `beebox-clerk/build/auto-build.sh` rebuilds `dist/chrome-mv3/` when clerk sources land on `main` (commit `4d7b6088d`, run by `.husky/post-commit` and `.husky/post-merge`). It does not cover edits made in a worktree. The popup still shows no source revision or build identity.

## Note 2026-12-26

Still open, but smaller. `beebox-clerk/wxt.config.ts` puts the build date in the
manifest (`version_name: "0.1 · built YYYY-MM-DD"`), so `chrome://extensions`
shows the day the loaded copy was built, and `build/auto-build.sh` rebuilds when
Clerk source lands on `main`. `BROWSE_CLERK=1 bin/browse` rebuilds its own test
copy when the source is newer.

What remains: Chrome keeps running the old copy until someone presses Reload.
Nothing in Clerk says that a newer build exists or that a background build
failed (the log is `beebox-clerk/.last-build.log`). The date also cannot tell
two builds of one day apart.

## Note 2026-12-26, second pass

Fixed. The build name now holds the time as well as the date, and the popup
compares the running build with the one on disk
(`beebox-clerk/src/platform/newer-build.ts`). When they differ it says so and
offers "Reload Clerk". Checked in Chrome for Testing: the notice appears after
the manifest on disk changes, and the button loads the new build.

Not covered: a background build that fails leaves no new build, so the popup
says nothing. The log is `beebox-clerk/.last-build.log`.
