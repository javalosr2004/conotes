import assert from "node:assert/strict";
import { test } from "node:test";
import {
  browserZone,
  draftOf,
  nextRunWords,
  scheduleOf,
  scheduleWords,
} from "./scheduleChoice";

const berlin = "Europe/Berlin";

test("each kind of repeat round-trips through its cron", () => {
  for (const cron of [
    "5 * * * *",
    "30 9 * * *",
    "0 9 * * 1-5",
    "15 18 * * 3",
    "0 0 1 * *",
  ]) {
    const draft = draftOf({ cron, timeZone: berlin }, "UTC");
    assert.deepEqual(scheduleOf(draft), { cron, timeZone: berlin }, cron);
  }
  assert.equal(scheduleOf(draftOf(null, berlin)), null);
  assert.equal(draftOf(null, berlin).timeZone, berlin);
});

test("a draft reads as the repeat someone picked", () => {
  assert.equal(
    draftOf({ cron: "0 9 * * 1-5", timeZone: berlin }, "UTC").repeat,
    "weekdays",
  );
  assert.equal(
    draftOf({ cron: "0 0 1 * *", timeZone: berlin }, "UTC").repeat,
    "custom",
  );
  const weekly = {
    ...draftOf(null, "UTC"),
    repeat: "weekly" as const,
    time: "07:45",
    weekday: 1,
  };
  assert.deepEqual(scheduleOf(weekly), { cron: "45 7 * * 1", timeZone: "UTC" });
});

test("schedules read as words, naming a zone only when it differs", () => {
  const words = (cron: string, zone = "UTC"): string =>
    scheduleWords({ cron, timeZone: zone }, "UTC");
  assert.equal(words("5 * * * *"), "Every hour at :05");
  assert.equal(words("30 9 * * *"), "Every day at 9:30 AM");
  assert.equal(words("0 9 * * 1-5"), "Weekdays at 9:00 AM");
  assert.equal(words("15 18 * * 3"), "Every Wednesday at 6:15 PM");
  assert.equal(words("0 0 1 * *"), "On schedule 0 0 1 * *");
  assert.equal(
    words("0 9 * * 1-5", berlin),
    "Weekdays at 9:00 AM, Europe/Berlin time",
  );
  assert.equal(scheduleWords(null, "UTC"), "Runs when you start it");
});

test("the next run reads relative to today", () => {
  const now = Date.parse("2026-12-16T10:00:00Z");
  const words = (iso: string): string => nextRunWords(iso, now, "UTC");
  assert.equal(words("2026-12-16T11:30:00Z"), "today at 11:30 AM");
  assert.equal(words("2026-12-17T08:00:00Z"), "tomorrow at 8:00 AM");
  assert.equal(words("2026-12-21T08:00:00Z"), "Mon, Dec 21 at 8:00 AM");
});

test("a new job starts in the browser's time zone, or UTC when the server would refuse it", () => {
  assert.equal(browserZone("America/Los_Angeles"), "America/Los_Angeles");
  assert.equal(browserZone("Not/A_Zone"), "UTC");
  assert.equal(browserZone(""), "UTC");
  assert.equal(browserZone(), Intl.DateTimeFormat().resolvedOptions().timeZone);
});

test("a custom schedule's spacing does not matter", () => {
  const draft = { ...draftOf(null, berlin), repeat: "custom" as const };
  assert.deepEqual(scheduleOf({ ...draft, cron: " 0\t9  * *\n1-5 " }), {
    cron: "0 9 * * 1-5",
    timeZone: berlin,
  });
});
