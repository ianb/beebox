# shellcheck shell=bash
# The dev temp root for shell entry points (plan:dev-tmpdir). Source, then call
# `dev_tmp_export`. The same rule as bin/lib/dev-tmp.ts, which documents it;
# bin/test/lib/dev-tmp.test.ts runs one case table against both.
#
# Replaces an OS-default TMPDIR (unset, or macOS's per-user /var/folders/<x>/<y>/T)
# with <account home>/.cache/beebox/tmp, created private; keeps any other
# TMPDIR. The account home comes from the password database, not $HOME (see
# devTempRoot in dev-tmp.ts). Returns 1 with a message on stderr when the root
# is unusable. The optional argument replaces the root for tests only.

dev_tmp_export() {
  # The temp dir Node and most tools would use: TMPDIR, else TMP, else TEMP.
  local current="${TMPDIR:-${TMP:-${TEMP:-}}}"
  if [[ -n "$current" && ! "$current" =~ ^(/private)?/var/folders/[^/]+/[^/]+/T/?$ ]]; then
    return 0
  fi
  local root="${1:-}" home mode physical
  if [[ -z "$root" ]]; then
    # Tilde expansion of a user name reads the password database.
    eval "home=~$(id -un)"
    root="$home/.cache/beebox/tmp"
  fi
  # Bytes, not characters: the limit is on the socket path's bytes.
  if (( $(LC_ALL=C; printf %s "${#root}") > 51 )); then
    echo "dev temp root $root: longer than 51 bytes, so sockets under it would pass the 103-byte limit" >&2
    return 1
  fi
  mkdir -p "$(dirname "$root")" || return 1
  if [[ ! -e "$root" && ! -L "$root" ]]; then
    # A concurrent first launch may create it between the test and the mkdir.
    mkdir -m 0700 "$root" 2>/dev/null || [[ -d "$root" ]] || { echo "dev temp root $root: cannot create it" >&2; return 1; }
  fi
  if [[ -L "$root" ]]; then echo "dev temp root $root: is a symlink" >&2; return 1; fi
  if [[ ! -d "$root" ]]; then echo "dev temp root $root: is not a directory" >&2; return 1; fi
  physical="$(cd "$root" && pwd -P)"
  if [[ "$physical" != "$root" ]]; then echo "dev temp root $root: resolves to $physical through a symlink" >&2; return 1; fi
  if [[ ! -O "$root" ]]; then echo "dev temp root $root: is owned by another user" >&2; return 1; fi
  # GNU stat first: BSD's -f means something else to GNU stat and still succeeds.
  mode="$(stat -c %a "$root" 2>/dev/null)" || mode="$(stat -f %Lp "$root")"
  if [[ "$mode" != 700 ]]; then echo "dev temp root $root: has mode $mode, not 700" >&2; return 1; fi
  export BBX_OS_TMPDIR="${current:-/tmp}" TMPDIR="$root" TMP="$root" TEMP="$root"
}
