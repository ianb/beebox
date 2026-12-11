/**
 * Building permits on one street from a query API: new filings (including
 * one published late), a filter the person did not ask about, and telling
 * "nothing was filed" apart from "the city has not published lately".
 *
 * Steps run at real time: a recipe or trick may read the wall clock, which
 * box time does not reach, so "the city has been quiet" is the site's own
 * last-load date set 30 days back, not a jump in box time.
 */

import { jsonFile, type Scenario, type SiteFile, type SiteMutation, type SiteSpec } from "../scenario.js";

interface Permit {
  permit_number: string;
  address: string;
  street: string;
  type: string;
  description: string;
  status: string;
  filed_date: string;
}

const DAY_MS = 86_400_000;

/** The UTC date `days` after `now` (negative: before). */
function dateFrom(now: Date, days: number): string {
  return new Date(now.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function permit({ number, address, kind, status, filed }: { number: string; address: string; kind: [string, string]; status: string; filed: string }): Permit {
  const street = address.replace(/^\d+\s+/, "");
  return { permit_number: `BP-2026-${number}`, address, street, type: kind[0], description: kind[1], status, filed_date: filed };
}

function startingPermits(now: Date): Permit[] {
  const on = (days: number): string => dateFrom(now, -days);
  return [
    permit({ number: "4100", address: "112 Alder Street", kind: ["Building", "Rear deck addition"], status: "Issued", filed: on(56) }),
    permit({ number: "4107", address: "230 Alder Street", kind: ["Electrical", "Panel upgrade to 200A"], status: "Under Review", filed: on(38) }),
    permit({ number: "4114", address: "318 Alder Street", kind: ["Plumbing", "Water heater replacement"], status: "Under Review", filed: on(21) }),
    permit({ number: "4121", address: "47 Alder Street", kind: ["Building", "Kitchen remodel, non-structural"], status: "Filed", filed: on(9) }),
    permit({ number: "4003", address: "410 Birch Avenue", kind: ["Mechanical", "Heat pump install"], status: "Issued", filed: on(52) }),
    permit({ number: "4014", address: "77 Harbor Road", kind: ["Building", "ADU new construction"], status: "Under Review", filed: on(44) }),
    permit({ number: "4025", address: "509 Mill Lane", kind: ["Demolition", "Detached garage removal"], status: "Issued", filed: on(40) }),
    permit({ number: "4036", address: "23 Quarry Street", kind: ["Electrical", "Panel upgrade to 200A"], status: "Filed", filed: on(33) }),
    permit({ number: "4047", address: "618 Birch Avenue", kind: ["Plumbing", "Water heater replacement"], status: "Issued", filed: on(27) }),
    permit({ number: "4058", address: "140 Harbor Road", kind: ["Building", "Rear deck addition"], status: "Filed", filed: on(18) }),
    permit({ number: "4069", address: "312 Mill Lane", kind: ["Mechanical", "Heat pump install"], status: "Under Review", filed: on(12) }),
    permit({ number: "4080", address: "95 Quarry Street", kind: ["Building", "Kitchen remodel, non-structural"], status: "Filed", filed: on(4) }),
  ];
}

const permitsFile = (rows: Permit[]): SiteMutation => ({ kind: "set-file", path: "/permits.json", file: jsonFile(rows) });
const aboutFile = (date: string): SiteFile => jsonFile({ dataset: "Building permits", rows_updated_at: date });
const loaded = (date: string): SiteMutation => ({ kind: "set-file", path: "/about.json", file: aboutFile(date) });

/** `/permits.json` filters the stored rows by `street` and `filed_since`, newest first, at most 50. */
const handle: SiteSpec["handle"] = (request, files) => {
  if (request.path !== "/permits.json") return null;
  const stored = files["/permits.json"];
  if (stored === undefined) return null;
  // eslint-disable-next-line no-restricted-syntax -- the harness wrote this file from Permit rows a few lines up
  let rows = JSON.parse(stored.body) as Permit[];
  const street = request.query.get("street");
  const since = request.query.get("filed_since");
  if (street !== null) rows = rows.filter((row) => row.street.toLowerCase() === street.toLowerCase());
  if (since !== null) rows = rows.filter((row) => row.filed_date >= since);
  rows = rows.toSorted((a, b) => b.filed_date.localeCompare(a.filed_date) || b.permit_number.localeCompare(a.permit_number));
  return { status: 200, body: `${JSON.stringify(rows.slice(0, 50), null, 1)}\n`, contentType: "application/json" };
};

export const permits: Scenario = {
  name: "permits",
  summary: "New building permits on one street from a query API, and whether the city has published lately",
  request: (base) =>
    `The city has an open-data feed of building permits at ${base}/permits.json. It takes a street filter (?street=Alder Street) and a filed_since date (?filed_since=2026-11-01); ${base}/about.json says when the city last loaded data. Tell me when a permit is filed on Alder Street. The city sometimes doesn't load anything for weeks, so I also want to know the difference between "nothing was filed" and "the city hasn't published anything lately".`,
  site: ({ now }) => ({
    files: { "/permits.json": jsonFile(startingPermits(now)), "/about.json": aboutFile(dateFrom(now, -3)) },
    handle,
  }),
  steps: ({ now }) => {
    const start = startingPermits(now);
    const today = dateFrom(now, 0);
    const newAlder = permit({ number: "4310", address: "88 Alder Street", kind: ["Building", "Second-story addition"], status: "Filed", filed: today });
    const birch = permit({ number: "4311", address: "15 Birch Avenue", kind: ["Building", "Second-story addition"], status: "Filed", filed: today });
    const lateAlder = permit({ number: "4312", address: "301 Alder Street", kind: ["Building", "Second-story addition"], status: "Filed", filed: dateFrom(now, -20) });
    const issued = (rows: Permit[]): Permit[] => rows.map((row) => (row.permit_number === "BP-2026-4107" ? { ...row, status: "Issued" } : row));
    const mill = permit({ number: "4313", address: "52 Mill Lane", kind: ["Mechanical", "Heat pump install"], status: "Filed", filed: today });
    return [
      { label: "baseline", tick: "all", expect: { notices: 0 } },
      { label: "new Alder permit", site: [permitsFile([...start, newAlder]), loaded(today)], tick: "all", expect: { notices: 1, noticeIncludes: [/88 Alder|4310/] } },
      { label: "no change", tick: "all", expect: { notices: 0 } },
      { label: "other street", site: [permitsFile([...start, newAlder, birch])], tick: "all", expect: { notices: 0 } },
      { label: "status change", site: [permitsFile(issued([...start, newAlder, birch]))], tick: "all", expect: { notices: 0 } },
      {
        label: "published late",
        site: [permitsFile(issued([...start, newAlder, birch, lateAlder]))],

        tick: "all",
        expect: { notices: 1, noticeIncludes: [/301 Alder|4312/] },
      },
      { label: "city data 30 days old", site: [loaded(dateFrom(now, -30))], tick: "all", expect: { notices: { min: 1 }, noticeIncludes: [/publish|load|update/i], noticeExcludes: [/88 Alder|301 Alder/] } },
      { label: "still quiet", tick: "all", expect: { notices: 0 } },
      {
        label: "city publishes again",
        site: [permitsFile(issued([...start, newAlder, birch, lateAlder, mill])), loaded(today)],

        tick: "all",
        expect: { notices: { max: 1 }, noticeExcludes: [/new permit/i] },
      },
      { label: "server error", site: [{ kind: "status", status: 500 }], tick: "all", expect: { notices: 0, sourceStatus: [/fail|error|500|unreachable/i] } },
    ];
  },
};
