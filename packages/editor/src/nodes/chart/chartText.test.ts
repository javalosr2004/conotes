import assert from "node:assert/strict";
import { test } from "node:test";
import { compactNumber, formatValue, timeTicks, wrapLabel } from "./chartText";

test("long labels wrap to two lines and end with an ellipsis", () => {
  assert.deepEqual(wrapLabel("Q1", 10), ["Q1"]);
  assert.deepEqual(wrapLabel("North America sales", 10), ["North", "America…"]);
  assert.deepEqual(wrapLabel("Revenue growth", 10), ["Revenue", "growth"]);
  assert.deepEqual(wrapLabel("Supercalifragilistic", 8), [
    "Supercal",
    "ifragil…",
  ]);
  for (const line of wrapLabel("a very long label with many words in it", 9)) {
    assert.ok(line.length <= 9);
  }
});

test("axis labels are compact and values carry their unit", () => {
  assert.equal(compactNumber(1_250_000), "1.25M");
  assert.equal(compactNumber(0), "0");
  assert.equal(formatValue(45, "%"), "45%");
  assert.equal(formatValue(1200, "users"), "1.2K users");
});

test("time ticks land on whole days, months and years inside the range", () => {
  const labels = (from: string, to: string): string[] =>
    timeTicks(Date.parse(from), Date.parse(to), 6).map((tick) => tick.label);
  assert.deepEqual(labels("2026-03-01", "2026-03-04"), [
    "Mar 1",
    "Mar 2",
    "Mar 3",
    "Mar 4",
  ]);
  assert.deepEqual(labels("2026-01-15", "2026-06-02"), [
    "Feb 2026",
    "Mar 2026",
    "Apr 2026",
    "May 2026",
    "Jun 2026",
  ]);
  assert.deepEqual(labels("2020-01-01", "2024-01-01"), [
    "2020",
    "2021",
    "2022",
    "2023",
    "2024",
  ]);
});
