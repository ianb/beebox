#!/usr/bin/env bash
# SessionStart: send a hand-started Claude session's Bash commands to the dev
# temp root instead of macOS's /var/folders (plan:dev-tmpdir). Sessions started
# by bin/launch-worktree-session already have it. Claude Code sources
# $CLAUDE_ENV_FILE before each Bash command. A failure loses the move, never the
# session: the hook always exits 0.
set -u
[[ -n "${CLAUDE_ENV_FILE:-}" && -n "${CLAUDE_PROJECT_DIR:-}" ]] || exit 0
# shellcheck source=../../bin/lib/dev-tmp.sh
. "$CLAUDE_PROJECT_DIR/bin/lib/dev-tmp.sh" || exit 0
before="${TMPDIR:-}"
dev_tmp_export || exit 0
[[ "${TMPDIR:-}" != "$before" ]] || exit 0
printf 'export BBX_OS_TMPDIR=%q TMPDIR=%q TMP=%q TEMP=%q\n' "$BBX_OS_TMPDIR" "$TMPDIR" "$TMP" "$TEMP" >> "$CLAUDE_ENV_FILE"
