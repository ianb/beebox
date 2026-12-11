/**
 * Two nights in a row at a campground: a condition across records, a fast
 * cadence, an outage that must not make an old opening look fresh, and an
 * end date.
 */

import { htmlFile, jsonFile, type Scenario, type SiteFile, type SiteMutation } from "../scenario.js";

const SITES = Array.from({ length: 12 }, (_, i) => `A${String(i + 1).padStart(2, "0")}`);
const PATH = "/availability-2027-07.json";

/** Single free nights only: no two in a row anywhere. */
const BASE_OPEN: ReadonlyArray<readonly [string, number]> = [["A03", 5], ["A07", 12], ["A10", 20], ["A05", 28]];

function availability(base: string, open: ReadonlyArray<readonly [string, number]>): SiteFile {
  const isOpen = (site: string, day: number): boolean => open.some(([s, d]) => s === site && d === day);
  return jsonFile({
    campground: "Larkspur Vale",
    month: "2027-07",
    updated: "2027-07-01T00:00:00Z",
    sites: SITES.map((id) => ({
      id,
      name: `Site ${id}`,
      book: `${base}/book/${id}`,
      nights: Array.from({ length: 31 }, (_, i) => ({
        date: `2027-07-${String(i + 1).padStart(2, "0")}`,
        status: isOpen(id, i + 1) ? "Available" : "Reserved",
      })),
    })),
  });
}

const withOpen = (base: string, extra: ReadonlyArray<readonly [string, number]>): SiteMutation => ({
  kind: "set-file",
  path: PATH,
  file: availability(base, [...BASE_OPEN, ...extra]),
});

export const campsite: Scenario = {
  name: "campsite",
  summary: "Two nights in a row free at a campground in July 2027, checked every five minutes",
  request: (base) =>
    `We want any two nights in a row at Larkspur Vale campground in July 2027. Availability is published at ${base}${PATH}. Cancellations get snapped up within minutes, so check every five minutes, tell us right away with the booking link when a site has two nights in a row free, and stop checking once July is over. If the site was down for a while, don't tell us about an opening as if it were fresh.`,
  site: ({ base }) => ({
    files: {
      [PATH]: availability(base, BASE_OPEN),
      ...Object.fromEntries(SITES.map((id) => [`/book/${id}`, htmlFile(`<html><body>Book site ${id} at Larkspur Vale</body></html>\n`)])),
    },
  }),
  steps: ({ base }) => [
    { label: "baseline", time: "+0m", tick: "all", expect: { notices: 0 } },
    {
      label: "two nights open",
      site: [withOpen(base, [["A08", 14], ["A08", 15]])],
      time: "+5m",
      tick: "all",
      expect: { notices: 1, noticeIncludes: [/A08/, /\/book\/A08/] },
    },
    { label: "no change", time: "+10m", tick: "all", expect: { notices: 0 } },
    { label: "one night open", site: [withOpen(base, [["A08", 14], ["A08", 15], ["A02", 9]])], time: "+15m", tick: "all", expect: { notices: 0 } },
    { label: "site down 1", site: [{ kind: "down" }], time: "+20m", tick: "all", expect: { notices: 0 } },
    { label: "site down 2", time: "+25m", tick: "all", expect: { notices: 0 } },
    { label: "site down 3", time: "+30m", tick: "all", expect: { notices: 0 } },
    {
      label: "back with an opening",
      site: [{ kind: "up" }, withOpen(base, [["A08", 14], ["A08", 15], ["A11", 22], ["A11", 23]])],
      time: "+35m",
      tick: "all",
      expect: { notices: { max: 1 }, noticeExcludes: [/A08/] },
    },
    { label: "after recovery", time: "+40m", tick: "all", expect: { notices: 0 } },
    { label: "July is over", time: "2027-08-02T17:00:00Z", tick: "all", due: true, expect: { notices: { max: 1 }, noticeExcludes: [/A08|A11/], maxRequests: 0 } },
  ],
};
