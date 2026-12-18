import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutChart } from "./chartLayout";
import type { ChartLayout } from "./chartLayout";
import { readChart } from "./chartSpec";
import { tweenLayout } from "./chartTween";

function layoutOf(mark: string, values: number[]): ChartLayout {
  const reading = readChart({
    mark,
    data: { values: values.map((y, x) => ({ x: `P${String(x)}`, y })) },
    encoding: { x: { field: "x" }, y: { field: "y" } },
  });
  assert.ok("chart" in reading);
  return layoutChart(reading.chart, 600);
}

test("a new point on a line grows out of the last one, with its dot", () => {
  const from = layoutOf("line", [1, 2]);
  const to = layoutOf("line", [1, 2, 3]);
  const start = tweenLayout(from, to, 0);
  const last = from.paths[0]?.points[1];
  assert.equal(start.paths[0]?.points[2]?.x, last?.x);
  assert.equal(start.dots[2]?.x, last?.x);
  assert.deepEqual(tweenLayout(from, to, 1), to);
});

test("a new bar grows up from the baseline and its label fades in", () => {
  const to = layoutOf("bar", [4, 6]);
  const start = tweenLayout(layoutOf("bar", [4]), to, 0);
  assert.equal(start.bars[1]?.h, 0);
  assert.equal(start.bars[1].y, to.baselineY);
  assert.equal(start.labels[1]?.opacity, 0);
});
