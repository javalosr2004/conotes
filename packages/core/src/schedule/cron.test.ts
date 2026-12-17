import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { isTimeZone, nextRun, parseCron } from "./cron";
import type { Cron } from "./cron";

const at = (iso: string): number => Date.parse(iso);
const iso = (time: number | null): string | null =>
  time === null ? null : new Date(time).toISOString();

function runs(
  cron: string,
  zone: string,
  from: string,
  count: number,
): (string | null)[] {
  const parsed = parseCron(cron);
  const out: (string | null)[] = [];
  let after = at(from);
  for (let i = 0; i < count; i += 1) {
    const next = nextRun(parsed, zone, after);
    out.push(iso(next));
    if (next === null) break;
    after = next;
  }
  return out;
}

test("parses numbers, ranges, steps, lists and names", () => {
  const cron = parseCron("*/15 9-17 1,15 JAN-mar mon-fri");
  assert.deepEqual([...cron.minutes], [0, 15, 30, 45]);
  assert.deepEqual([...cron.hours], [9, 10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual([...cron.days], [1, 15]);
  assert.deepEqual([...cron.months], [1, 2, 3]);
  assert.deepEqual([...cron.weekdays], [1, 2, 3, 4, 5]);
  assert.deepEqual([...parseCron("0 0 * * 7").weekdays], [0]);
  assert.deepEqual([...parseCron("0 0 * * 5-7").weekdays], [5, 6, 0]);
  assert.deepEqual([...parseCron("5/20 * * * *").minutes], [5, 25, 45]);
});

test("refuses schedules it cannot read, saying which field", () => {
  for (const [text, message] of [
    ["60 * * * *", /minute/],
    ["* 24 * * *", /hour/],
    ["* * 0 * *", /day of the month/],
    ["* * * 13 *", /month/],
    ["* * * * 8", /day of the week/],
    ["*/0 * * * *", /minute/],
    ["5-1 * * * *", /minute/],
    ["* * * * * *", /five/],
    ["@daily", /five/],
    ["a * * * *", /minute/],
  ] as const) {
    assert.throws(() => parseCron(text), message, text);
  }
});

test("knows real time zones", () => {
  assert.ok(isTimeZone("Europe/Berlin"));
  assert.ok(isTimeZone("UTC"));
  assert.equal(isTimeZone("Mars/Olympus"), false);
  assert.equal(isTimeZone(""), false);
});

test("weekdays at nine in Berlin follow the local clock through DST", () => {
  assert.deepEqual(
    runs("0 9 * * 1-5", "Europe/Berlin", "2026-03-26T12:00:00Z", 3),
    [
      "2026-03-27T08:00:00.000Z",
      "2026-03-30T07:00:00.000Z",
      "2026-03-31T07:00:00.000Z",
    ],
  );
});

test("a time the clock skips runs once, when the clock jumps", () => {
  assert.deepEqual(
    runs("30 2 * * *", "Europe/Berlin", "2026-03-28T12:00:00Z", 2),
    ["2026-03-29T01:00:00.000Z", "2026-03-30T00:30:00.000Z"],
  );
  assert.deepEqual(
    runs("0,30 2 * * *", "Europe/Berlin", "2026-03-29T00:00:00Z", 2),
    ["2026-03-29T01:00:00.000Z", "2026-03-30T00:00:00.000Z"],
  );
});

test("a time the clock repeats runs once, unless every hour is asked for", () => {
  assert.deepEqual(
    runs("30 2 * * *", "Europe/Berlin", "2026-10-24T12:00:00Z", 2),
    ["2026-10-25T00:30:00.000Z", "2026-10-26T01:30:00.000Z"],
  );
  assert.deepEqual(
    runs("30 * * * *", "Europe/Berlin", "2026-10-24T23:45:00Z", 4),
    [
      "2026-10-25T00:30:00.000Z",
      "2026-10-25T01:30:00.000Z",
      "2026-10-25T02:30:00.000Z",
      "2026-10-25T03:30:00.000Z",
    ],
  );
});

test("day of the month and day of the week match either when both are set", () => {
  assert.deepEqual(runs("0 0 13 * 5", "UTC", "2026-11-01T00:00:00Z", 3), [
    "2026-11-06T00:00:00.000Z",
    "2026-11-13T00:00:00.000Z",
    "2026-11-20T00:00:00.000Z",
  ]);
  assert.deepEqual(runs("0 0 */10 * 5", "UTC", "2026-11-01T00:00:00Z", 2), [
    "2026-12-11T00:00:00.000Z",
    "2027-01-01T00:00:00.000Z",
  ]);
});

test("a date that never comes has no next run, and leap days wait for one", () => {
  assert.deepEqual(runs("0 0 31 2 *", "UTC", "2026-01-01T00:00:00Z", 1), [
    null,
  ]);
  assert.deepEqual(runs("0 0 29 2 *", "UTC", "2026-01-01T00:00:00Z", 1), [
    "2028-02-29T00:00:00.000Z",
  ]);
});

function matchesUtc(cron: Cron, time: number): boolean {
  const date = new Date(time);
  const day = cron.days.has(date.getUTCDate());
  const weekday = cron.weekdays.has(date.getUTCDay());
  const dayMatches =
    cron.anyDay || cron.anyWeekday ? day && weekday : day || weekday;
  return (
    cron.minutes.has(date.getUTCMinutes()) &&
    cron.hours.has(date.getUTCHours()) &&
    cron.months.has(date.getUTCMonth() + 1) &&
    dayMatches
  );
}

const field = (low: number, high: number): fc.Arbitrary<string> =>
  fc.oneof(
    fc.constant("*"),
    fc.integer({ min: low, max: high }).map(String),
    fc
      .tuple(
        fc.integer({ min: low, max: high }),
        fc.integer({ min: 1, max: 9 }),
      )
      .map(([start, step]) => `${String(start)}/${String(step)}`),
    fc
      .uniqueArray(fc.integer({ min: low, max: high }), {
        minLength: 1,
        maxLength: 4,
      })
      .map((values) => values.join(",")),
  );

const cronText = fc
  .tuple(field(0, 59), field(0, 23), field(1, 28), field(1, 12), field(0, 6))
  .map((fields) => fields.join(" "));

const zones = fc.constantFrom(
  "UTC",
  "Europe/Berlin",
  "America/New_York",
  "Australia/Lord_Howe",
  "Asia/Kolkata",
);

test("the next run is later, on a matching minute, and none is skipped", () => {
  fc.assert(
    fc.property(
      cronText,
      fc.integer({
        min: at("2026-01-01T00:00:00Z"),
        max: at("2027-12-31T00:00:00Z"),
      }),
      (text, after) => {
        const cron = parseCron(text);
        const next = nextRun(cron, "UTC", after);
        assert.ok(next !== null && next > after);
        const date = new Date(next);
        assert.ok(cron.minutes.has(date.getUTCMinutes()));
        assert.ok(cron.hours.has(date.getUTCHours()));
        const minute = 60_000;
        const stop = Math.min(next, after + 2 * 24 * 60 * minute);
        for (
          let t = Math.floor(after / minute) * minute + minute;
          t < stop;
          t += minute
        ) {
          assert.equal(matchesUtc(cron, t), false, iso(t) ?? "");
        }
      },
    ),
    { numRuns: 60 },
  );
});

test("runs in any zone come in order, a minute or more apart", () => {
  fc.assert(
    fc.property(
      cronText,
      zones,
      fc.integer({
        min: at("2026-01-01T00:00:00Z"),
        max: at("2027-12-31T00:00:00Z"),
      }),
      (text, zone, start) => {
        const cron = parseCron(text);
        let after = start;
        for (let i = 0; i < 5; i += 1) {
          const next = nextRun(cron, zone, after);
          assert.ok(
            next !== null &&
              next >= Math.floor(after / 60_000) * 60_000 + 60_000,
          );
          assert.equal(next % 60_000, 0);
          after = next;
        }
      },
    ),
  );
});
