#!/usr/bin/env bash
# Pure routing-state projection for bin/workstreams list. States:
# launching | live | scheduled | removed | stale | dormant | uncertain.

# shellcheck source=session-registry.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/session-registry.sh"

workstream_iso_epoch() {
  local value="$1"
  [ -n "$value" ] || return 1
  date -j -u -f '%Y-%m-%dT%H:%M:%SZ' "$value" +%s 2>/dev/null \
    || date -u -d "$value" +%s 2>/dev/null
}

workstream_epoch_iso() {
  local value="$1"
  date -j -u -f '%s' "$value" '+%Y-%m-%dT%H:%M:%SZ' 2>/dev/null \
    || date -u -d "@$value" '+%Y-%m-%dT%H:%M:%SZ' 2>/dev/null
}

# workstream_schedule_row <schedules-list-json> <name>
# The `schedule` field of one `bin/workstreams list` row: the named schedule's
# entry in `bin/schedules list --json`, or null for a workstream that is not a
# schedule. `heartbeat` is the whole scheduler's last tick rather than this
# schedule's — carried per row so a reader that only ever sees rows can still
# tell that the tick itself stopped, which is what makes `overdue` trustworthy.
workstream_schedule_row() {
  jq -c --arg name "$2" '
    ((.schedules | map(select(.name == $name)) | first) // null) as $s
    | if $s == null then null else {
        cadence: $s.cadence, enabled: $s.enabled,
        lastRunAt: $s.lastRunAt, lastOutcome: $s.lastOutcome,
        overdue: $s.overdue, nextDueAt: $s.nextDueAt, openAlerts: $s.openAlerts,
        heartbeat: (if .lastTickAt == null then null else {lastTickAt: .lastTickAt} end)
      } end' <<<"$1"
}

# workstream_routing_json <exists> <agent-state> <record-json> <tip-epoch> <dir-epoch> <now-epoch>
workstream_routing_json() {
  local exists="$1" agent_state="$2" record="$3" tip_epoch="$4" dir_epoch="$5" now_epoch="$6"
  local launched_at removed_at archived_at candidate last_epoch="" state action last_iso=""
  local launch launch_state
  launched_at=$(printf '%s' "$record" | jq -r '.launchedAt // empty' 2>/dev/null || true)
  removed_at=$(printf '%s' "$record" | jq -r '.removed.at // empty' 2>/dev/null || true)
  archived_at=$(printf '%s' "$record" | jq -r '.archived.at // empty' 2>/dev/null || true)
  for candidate in \
    "$(workstream_iso_epoch "$launched_at" 2>/dev/null || true)" \
    "$(workstream_iso_epoch "$removed_at" 2>/dev/null || true)" \
    "$tip_epoch"; do
    case "$candidate" in ''|*[!0-9]*) continue ;; esac
    [ -z "$last_epoch" ] || [ "$candidate" -le "$last_epoch" ] || last_epoch="$candidate"
    [ -n "$last_epoch" ] || last_epoch="$candidate"
  done
  # Directory mtime is only a fallback for uncommitted-only work. Treating it
  # as a peer would let installs and other top-level churn reset the stale clock.
  if [ -z "$last_epoch" ]; then
    case "$dir_epoch" in ''|*[!0-9]*) ;; *) last_epoch="$dir_epoch" ;; esac
  fi
  [ -z "$last_epoch" ] || last_iso=$(workstream_epoch_iso "$last_epoch")

  launch=$(session_registry_launch_status_from_record "$record" "$now_epoch")
  launch_state=$(jq -r '.state' <<<"$launch")

  if [ "$agent_state" = "unknown" ] || [ -n "$archived_at" ]; then
    state="uncertain"; action="investigate"
  elif [ "$agent_state" = "live" ]; then
    state="live"; action="manual-forward"
  elif [ "$launch_state" = "active" ] && [ "$agent_state" = "launching" ]; then
    state="launching"; action="wait-for-launch"
  elif [ "$launch_state" != "none" ]; then
    state="uncertain"; action="investigate"
  elif [ "$agent_state" = "none" ] && session_registry_is_scheduled "$record"; then
    # Placed after the launch-state branches on purpose: `live`, `launching`,
    # and `unknown` are fail-closed answers about a running agent, and a
    # schedule's record must never talk over one.
    state="scheduled"; action="resume-with-briefing"
  elif [ "$exists" != "true" ] && [ -n "$removed_at" ]; then
    state="removed"; action="resume-with-briefing"
  elif [ -n "$last_epoch" ] && [ $((now_epoch - last_epoch)) -ge $((14 * 24 * 60 * 60)) ]; then
    state="stale"; action="new-stream-preferred"
  elif [ "$exists" = "true" ]; then
    state="dormant"; action="resume-with-briefing"
  else
    state="uncertain"; action="investigate"
  fi
  jq -cn --arg state "$state" --arg action "$action" --arg last "$last_iso" \
    '{state:$state,action:$action,lastActivityAt:(if $last == "" then null else $last end)}'
}

# workstream_registry_fast_rows <include-removed> <now-epoch> <registry-file>...
#
# One jq pass over the registry files, for `bin/workstreams list`. A removed
# workstream leaves its record behind for good, so the registry only grows, and
# classifying each record with the per-record functions above costs about 30
# processes a record: at 270 records the listing outran the dashboard's
# 30-second limit. Prints one line per non-empty file, in argument order:
#
#   <name> TAB <fast|skip|slow> TAB <row JSON, or - when not fast>
#
# `fast` and `skip` are answered here only for the plain case: a valid object
# with no launch in flight and well-formed stamps. Everything else is `slow`,
# which sends the caller back to session_registry_summary and
# workstream_routing_json. The row assumes no worktree, no test1 clone, and no
# schedule entry; the caller checks those and falls back to slow when one
# holds. The projection here must agree with those functions:
# bin/test/workstreams.list.test.ts compares the two paths.
workstream_registry_fast_rows() {
  local include_removed="$1" now_epoch="$2"
  shift 2
  [ $# -ge 1 ] || return 0
  jq -n -R -r --arg includeRemoved "$include_removed" --argjson now "$now_epoch" '
    def stamp: . == null or (type == "string" and test("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$"));
    def plain: type == "null" or type == "object";
    def epoch: if . == null then null else (try fromdateiso8601 catch null) end;
    reduce inputs as $line ([];
      if length > 0 and .[-1].file == input_filename then .[-1].text += $line + "\n"
      else . + [{file: input_filename, text: ($line + "\n")}] end)
    | .[]
    | (.file | split("/") | last | sub("\\.json$"; "")) as $name
    | (.text | try fromjson catch null) as $r
    | if ($r | type) != "object"
        or $r.launch != null
        or (($r.removed // null) | plain | not)
        or (($r.archived // null) | plain | not)
        or (($r.launchedAt // null) | stamp | not)
        or (($r.removed.at? // null) | stamp | not)
        or (($r.archived.at? // null) | stamp | not)
      then "\($name)\tslow\t-"
      else
        ($r.kind == "scheduled") as $scheduled
        | ($r.removed.at? // null) as $removedAt
        | if ($scheduled | not) and ($includeRemoved != "true" or $r.removed == null)
          then "\($name)\tskip\t-"
          else
            ([($r.launchedAt // null | epoch), ($removedAt | epoch)] | map(select(. != null)) | max) as $last
            | (if ($r.archived.at? // null) != null then ["uncertain", "investigate"]
               elif $scheduled then ["scheduled", "resume-with-briefing"]
               elif $removedAt != null then ["removed", "resume-with-briefing"]
               elif $last != null and ($now - $last) >= (14 * 24 * 60 * 60) then ["stale", "new-stream-preferred"]
               else ["uncertain", "investigate"] end) as $route
            | {
                name: $name,
                branch: ($r.branch // ("worktree-" + $name)),
                path: null, box: null, url: null, git: null,
                runtime: {state: "absent"},
                agent: {state: "none", reason: "no-worktree"},
                session: {
                  agent: ($r.agent // null),
                  hasSession: ((($r.sessionId // null) != null) or (($r.agent // null) == "codex")),
                  tty: ($r.tty // null),
                  baseSha: ($r.baseSha // null),
                  removed: ($r.removed // null),
                  archived: ($r.archived // null),
                  description: ($r.description // null),
                  launch: {state: "none", startedAt: null, expiresAt: null, failedAt: null, reason: null}
                },
                routing: {state: $route[0], action: $route[1], lastActivityAt: (if $last == null then null else ($last | todate) end)},
                boxState: {testSetup: false, keepUnmerged: false, pristine: null},
                schedule: null
              }
            | "\($name)\tfast\t\(tojson)"
          end
      end' "$@"
}
