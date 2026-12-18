import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChartSpec } from "@conotes/protocol";
import { layoutChart } from "./chartLayout";
import { tweenLayout } from "./chartTween";

const spec = (values: number[]): ChartSpec => ({
  type: "line",
  title: "",
  unit: "",
  data: values.map((value, index) => ({ label: String(index), value })),
});

test("a new point grows out of the last one, its labels hidden at first", () => {
  const from = layoutChart(spec([1, 2]), 600);
  const to = layoutChart(spec([1, 2, 3]), 600);
  const start = tweenLayout(from, to, 0, true);
  assert.equal(start.points[2]?.x, from.points[1]?.x);
  assert.equal(start.points[2]?.shown, 0);
  assert.equal(start.points[0]?.x, from.points[0]?.x);
  assert.deepEqual(tweenLayout(from, to, 1, true).points, to.points);
});

test("bars grow up from the baseline", () => {
  const from = layoutChart({ ...spec([4]), type: "bar" }, 600);
  const to = layoutChart({ ...spec([4, 6]), type: "bar" }, 600);
  const entered = tweenLayout(from, to, 0, false).points[1];
  assert.ok(entered);
  assert.equal(entered.barHeight, 0);
  assert.equal(entered.barY, to.baselineY);
});
