// # Staying inside the Sheets request quota
//
// Google allows 60 Sheets reads a minute and answers 429 past that. The guard
// sends at most 50 a minute, waits after a 429, and stops when waiting does
// not help. The clock here is fake: `waits` lists every wait it was asked for.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import ky from "ky";
import { createSheetsQuota } from "../../../src/services/google-drive/sheets-quota.js";
import { createGoogleDriveService } from "../../../src/services/google-drive/core.js";
import { createFakeGoogleAuth } from "../../../src/services/google-auth.js";

function fakeClock() {
  let time = Date.parse("2026-12-01T12:00:00Z");
  const waits: number[] = [];
  return {
    waits,
    clock: {
      now: () => time,
      wait: async (ms: number) => { waits.push(ms); time += ms; },
      random: () => 0,
    },
  };
}

/** A request answering each status in turn, then the last one for ever. */
function answering(statuses: number[], headers?: Record<string, string>) {
  const calls = { count: 0 };
  const request = async () => {
    const status = statuses[Math.min(calls.count, statuses.length - 1)] ?? 200;
    calls.count += 1;
    await ky.get("https://sheets.example.com/", {
      retry: 0,
      fetch: async () => new Response("{}", { status, headers: headers ?? {} }),
    });
    return "read";
  };
  return { calls, request };
}

const outcome = (run: Promise<unknown>) => run.then(() => "ok", (e: unknown) => (e instanceof Error ? e.name : "unknown"));

void test("The 51st request in a minute waits for the first to leave the window", async (t) => {
  const { clock, waits } = fakeClock();
  const quota = createSheetsQuota({ clock });
  const { request } = answering([200]);
  for (let i = 0; i < 50; i++) await quota.run(request);
  t.check(waits, []);
  await quota.run(request);
  t.check(waits, [60_000]);
});

void test("A 429 waits and tries again, by Retry-After when Google sends one", async (t) => {
  const plain = fakeClock();
  const twice = answering([429, 429, 200]);
  t.check(await createSheetsQuota({ clock: plain.clock }).run(twice.request), "read");
  t.check(plain.waits, [2_000, 4_000]);

  const told = fakeClock();
  t.check(await createSheetsQuota({ clock: told.clock }).run(answering([429, 200], { "retry-after": "20" }).request), "read");
  t.check(told.waits, [20_000]);
});

// Five waits add up to 62 seconds, past Google's one-minute refill. After that
// the rest of the instance's requests are not sent at all.
void test("A quota that stays used up stops the instance", async (t) => {
  const { clock, waits } = fakeClock();
  const quota = createSheetsQuota({ clock });
  const refused = answering([429]);
  t.check(await outcome(quota.run(refused.request)), "SheetsQuotaError");
  t.check({ waits, sent: refused.calls.count }, { waits: [2_000, 4_000, 8_000, 16_000, 32_000], sent: 6 });

  const later = answering([200]);
  t.check(await outcome(quota.run(later.request)), "SheetsQuotaError");
  t.check(later.calls.count, 0);
});

void test("A Retry-After over a minute stops without waiting, and 3 minutes is the most one instance waits", async (t) => {
  const long = fakeClock();
  t.check(await outcome(createSheetsQuota({ clock: long.clock }).run(answering([429], { "retry-after": "3600" }).request)), "SheetsQuotaError");
  t.check(long.waits, []);

  // Three full windows are 180 seconds of pacing; the fourth would pass the limit.
  const busy = fakeClock();
  const quota = createSheetsQuota({ clock: busy.clock });
  const { request } = answering([200]);
  for (let i = 0; i < 200; i++) await quota.run(request);
  t.check(busy.waits, [60_000, 60_000, 60_000]);
  t.check(await outcome(quota.run(request)), "SheetsQuotaError");
});

void test("Any other failure is not the quota's to handle", async (t) => {
  const { clock, waits } = fakeClock();
  const missing = answering([404]);
  t.check(await outcome(createSheetsQuota({ clock }).run(missing.request)), "HTTPError");
  t.check({ waits, sent: missing.calls.count }, { waits: [], sent: 1 });
});

// The real service sends Sheets calls through the guard: one refusal costs one
// more request, where ky's own retry would have sent it again in 0.3 seconds.
void test("The Drive service waits out a refused Sheets read", async (t) => {
  const realFetch = globalThis.fetch;
  t.teardown(() => { globalThis.fetch = realFetch; });
  const sentAt: number[] = [];
  globalThis.fetch = async () => {
    sentAt.push(Date.now());
    return sentAt.length === 1
      ? new Response("{}", { status: 429, headers: { "retry-after": "1" } })
      : Response.json({ values: [["Name"]] });
  };
  const drive = createGoogleDriveService(createFakeGoogleAuth());
  t.check(await drive.getSheetValues("sheet-1", { sheetTitle: "Sheet1" }), [["Name"]]);
  t.check({ requests: sentAt.length, waited: (sentAt[1] ?? 0) - (sentAt[0] ?? 0) >= 990 }, { requests: 2, waited: true });
});
