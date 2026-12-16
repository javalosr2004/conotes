import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChartSpec } from "@conotes/protocol";
import {
  compactNumber,
  formatValue,
  layoutChart,
  wrapLabel,
} from "./chartLayout";

const spec = (values: number[], labels?: string[]): ChartSpec => ({
  type: "bar",
  title: "",
  unit: "",
  data: values.map((value, index) => ({
    label: labels?.[index] ?? `P${index + 1}`,
    value,
  })),
});

test("positive bars rise from a baseline at the bottom of the plot", () => {
  const layout = layoutChart(spec([10, 20, 40]), 600, false);
  assert.equal(layout.baselineY, layout.plotBottom);
  const [low, , high] = layout.points;
  assert.ok(low !== undefined && high !== undefined);
  assert.ok(high.barHeight > low.barHeight);
  assert.equal(low.barY + low.barHeight, layout.baselineY);
  assert.equal(layout.ticks[0]?.label, "40");
  assert.equal(layout.ticks.at(-1)?.label, "0");
});

test("negative values hang below a baseline inside the plot", () => {
  const layout = layoutChart(spec([30, -10, 20]), 600, false);
  assert.ok(layout.baselineY > layout.plotTop);
  assert.ok(layout.baselineY < layout.plotBottom);
  const negative = layout.points[1];
  assert.ok(negative !== undefined);
  assert.equal(negative.barY, layout.baselineY);
  assert.ok(negative.y > layout.baselineY);
  assert.ok(layout.ticks.some((tick) => tick.label === "0"));
  assert.ok(layout.ticks.some((tick) => tick.label.startsWith("-")));
  assert.ok(layout.labelY > layout.plotBottom + 18);
});

test("all negative values scale down from a baseline at the top", () => {
  const layout = layoutChart(spec([-5, -20]), 600, false);
  assert.equal(layout.baselineY, layout.plotTop);
  assert.ok(
    (layout.points[1]?.barHeight ?? 0) > (layout.points[0]?.barHeight ?? 0),
  );
});

test("every point stays inside the chart's width and height", () => {
  const layout = layoutChart(spec([5, -3, 12, 8, -9, 1, 4, 7]), 320, false);
  for (const point of layout.points) {
    assert.ok(
      point.barX >= layout.plotLeft &&
        point.barX + point.barWidth <= layout.width,
    );
    assert.ok(point.barY >= layout.plotTop - 0.001);
    assert.ok(point.barY + point.barHeight <= layout.plotBottom + 0.001);
  }
});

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

test("crowded charts label every few points so labels never overlap", () => {
  const values = Array.from({ length: 30 }, (_, index) => index);
  const layout = layoutChart(spec(values), 400, false);
  const labelled = layout.points.filter((point) => point.lines.length > 0);
  assert.ok(labelled.length < values.length);
  assert.equal(layout.points[0]?.lines.length, 1);
  assert.equal(layout.showValues, false);
});

test("while streaming, the last point is left out", () => {
  const streamed = layoutChart(spec([1, 2, 3]), 600, true);
  assert.equal(streamed.points.length, 2);
  const done = layoutChart(spec([1, 2, 3]), 600, false);
  assert.equal(done.points.length, 3);
});

test("axis labels are compact and values carry their unit", () => {
  assert.equal(compactNumber(1_250_000), "1.25M");
  assert.equal(compactNumber(0), "0");
  assert.equal(formatValue(45, "%"), "45%");
  assert.equal(formatValue(1200, "users"), "1.2K users");
});
