import { Link } from "@tanstack/react-router";
import { Button, Badge } from "./ui.js";
import { Markdown } from "./Markdown.js";
import { useEffect, useRef, type ReactNode } from "react";
import { friendlyTimestamp } from "../lib/format.js";
import { trpc } from "../trpc.js";
import { WorkstreamActions } from "./WorkstreamActions.js";
import type { ScheduleAlert, ScheduleAlertPriority } from "../../shared/schedules.js";
import type { Workstream } from "../types.js";

/** The same words and colors the popups use: the page and the notification
 *  say one thing. */
const priorityTones = {
  important: "danger",
  normal: "warning",
  fyi: "neutral",
} as const;

const PRIORITY_GROUPS = [
  { priority: "important", heading: "Important — act today" },
  { priority: "normal", heading: "Normal — review in the daily digest" },
  { priority: "fyi", heading: "FYI — closes after one digest" },
] as const satisfies ReadonlyArray<{ priority: ScheduleAlertPriority; heading: string }>;

const CLOSED_BY_TEXT = {
  person: "acknowledged",
  digest: "closed by the digest",
  schedule: "condition cleared",
} as const;

const PRIVATE_ISSUES_PREFIX = "private-issues/";

/** A standing condition's issue, opened in the issue browser. Filing writes
 *  only under `private-issues/` (bin/lib/schedules-filing.ts). */
function FiledIssue({ path }: { path: string }) {
  const relPath = path.startsWith(PRIVATE_ISSUES_PREFIX) ? path.slice(PRIVATE_ISSUES_PREFIX.length) : null;
  return (
    <p className="schedule-alert-standing">
      Filed as{" "}
      {relPath === null
        ? <code>{path}</code>
        : <Link to="/issues" search={{ issue: relPath, issueVisibility: "private" }}><code>{path}</code></Link>}
    </p>
  );
}

function AlertBody({ alert, showSchedule }: { alert: ScheduleAlert; showSchedule: boolean }) {
  return (
    <div className="schedule-alert-body">
      <div className="schedule-alert-head">
        <Badge tone={priorityTones[alert.priority]}>{alert.priority}</Badge>
        {showSchedule ? <span className="schedule-alert-schedule">{alert.workstream}</span> : null}
        <strong>{alert.title}</strong>
        <span className="muted">{friendlyTimestamp(alert.createdAt)}</span>
        {alert.runId ? <code className="muted">{alert.runId.startsWith("run-") ? alert.runId : `run-${alert.runId}`}</code> : null}
      </div>
      {alert.condition !== null && alert.occurrences > 1 ? (
        <p className="muted schedule-alert-standing">
          seen {alert.occurrences} times, last {friendlyTimestamp(alert.lastSeenAt)}
        </p>
      ) : null}
      {alert.issue !== null ? <FiledIssue path={alert.issue} /> : null}
      {alert.issue === null && alert.filingError !== null ? (
        <p className="action-error schedule-alert-standing">Could not file this as an issue: {alert.filingError}</p>
      ) : null}
      {alert.message ? <div className="schedule-alert-message"><Markdown source={alert.message} /></div> : null}
      {alert.details ? <Markdown source={alert.details} /> : null}
    </div>
  );
}

export interface ScheduleAlertListProps {
  alerts: ScheduleAlert[];
  onAcknowledge(id: string): void;
  acknowledging: string | null;
  error: string | null;
  selectedAlert?: string | null;
  /** Name each alert's schedule: the all-schedules page mixes them. */
  showSchedule?: boolean;
  /** Wraps an open alert's Acknowledge button, e.g. in its schedule's Resume. */
  actions?: (alert: ScheduleAlert, acknowledge: ReactNode) => ReactNode;
}

function rowClass(alert: ScheduleAlert, selected: string | null): string | undefined {
  return alert.id === selected ? "schedule-alert-selected" : undefined;
}

/** Presentational: open alerts grouped by priority, closed ones folded away. */
export function ScheduleAlertList({ alerts, onAcknowledge, acknowledging, error, selectedAlert, showSchedule, actions }: ScheduleAlertListProps) {
  const open = alerts.filter((alert) => alert.state === "open");
  const closed = alerts.filter((alert) => alert.state === "acknowledged");
  const selected = selectedAlert ?? null;
  const named = showSchedule ?? false;
  const focusedAlert = useRef<string | null>(null);
  useEffect(() => {
    if (selected === null || focusedAlert.current === selected) return;
    const row = document.getElementById(`schedule-alert-${selected}`);
    if (row === null) return;
    row.scrollIntoView({ block: "center" });
    row.focus({ preventScroll: true });
    focusedAlert.current = selected;
  }, [selected]);
  const selectedMissing = selected !== null && !alerts.some((alert) => alert.id === selected);
  return (
    <section className="schedule-alerts" aria-label="Schedule alerts">
      <h2>Alerts <small>{open.length} open</small></h2>
      {error ? <p className="action-error" role="alert">{error}</p> : null}
      {selectedMissing ? <p className="action-error" role="alert">Alert {selected} is no longer available.</p> : null}
      {open.length === 0 ? <p className="empty-state">No open alerts.</p> : PRIORITY_GROUPS.map((group) => {
        const members = open.filter((alert) => alert.priority === group.priority);
        if (members.length === 0) return null;
        return (
          <div key={group.priority} className="schedule-alert-group">
            <h3>{group.heading} <small>{members.length}</small></h3>
            <ul role="list" className="schedule-alert-list">
              {members.map((alert) => {
                const acknowledge = (
                  <Button
                    type="button"
                    disabled={acknowledging === alert.id}
                    onClick={() => onAcknowledge(alert.id)}
                  >
                    {acknowledging === alert.id ? "Acknowledging…" : "Acknowledge"}
                  </Button>
                );
                return (
                  <li key={alert.id} id={`schedule-alert-${alert.id}`} className={rowClass(alert, selected)} tabIndex={-1}>
                    <AlertBody alert={alert} showSchedule={named} />
                    {actions ? actions(alert, acknowledge) : acknowledge}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {closed.length > 0 ? (
        <details className="schedule-alerts-acknowledged" open={closed.some((alert) => alert.id === selected)}>
          <summary>Closed in the last 14 days <small>{closed.length}</small></summary>
          <ul role="list" className="schedule-alert-list">
            {closed.map((alert) => (
              <li key={alert.id} id={`schedule-alert-${alert.id}`} className={rowClass(alert, selected)} tabIndex={-1}>
                <AlertBody alert={alert} showSchedule={named} />
                <span className="muted">
                  {CLOSED_BY_TEXT[alert.closedBy ?? "person"]} {alert.acknowledgedAt ? friendlyTimestamp(alert.acknowledgedAt) : "at an unrecorded time"}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

/**
 * The alerts of one scheduled workstream, or of every schedule when `name` is
 * null: fetched here, acknowledged through `bin/schedules ack` on the server,
 * rendered by the list above. Each open alert also gets its schedule's
 * Resume (or Focus, when a run is live), so an alert that needs the boxholder
 * leads straight back to the workstream. `withActions: false` is for a place
 * that already shows them, the dashboard row.
 */
export function ScheduleAlerts({ name, selectedAlert, withActions: withActionsProp }: { name: string | null; selectedAlert?: string | null; withActions?: boolean }) {
  const withActions = withActionsProp ?? true;
  const alerts = trpc.schedules.alerts.useQuery({ workstream: name }, { staleTime: 10_000 });
  const workstreams = trpc.workstreams.list.useQuery(undefined, { enabled: withActions, staleTime: 10_000 });
  const rows = new Map<string, Workstream>((workstreams.data?.items ?? []).map((row) => [row.name, row]));
  const utils = trpc.useUtils();
  const acknowledge = trpc.schedules.acknowledge.useMutation({
    async onSuccess() {
      // Every alerts query: the per-schedule and all-schedules views share records.
      await utils.schedules.alerts.invalidate();
      await utils.workstreams.list.invalidate();
    },
  });
  if (alerts.isLoading) {
    return <div className="loading-skeleton" aria-busy="true"><span /><span /></div>;
  }
  if (alerts.isError) {
    return (
      <div className="error-state">
        <p>Couldn’t load alerts for {name ?? "all schedules"}: {alerts.error.message}</p>
        <Button type="button" onClick={() => void alerts.refetch()}>Retry</Button>
      </div>
    );
  }
  return (
    <ScheduleAlertList
      alerts={alerts.data?.items ?? []}
      acknowledging={acknowledge.isPending ? acknowledge.variables.id : null}
      error={acknowledge.isError ? acknowledge.error.message : null}
      selectedAlert={selectedAlert ?? null}
      showSchedule={name === null}
      onAcknowledge={(id) => acknowledge.mutate({ id })}
      actions={(alert, ack) => {
        const row = withActions ? rows.get(alert.workstream) : undefined;
        return row ? <WorkstreamActions row={row}>{ack}</WorkstreamActions> : ack;
      }}
    />
  );
}
