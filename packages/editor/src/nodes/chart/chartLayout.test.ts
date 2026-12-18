import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutChart } from "./chartLayout";
import type { ChartLayout } from "./chartLayout";
import { readChart } from "./chartSpec";

function layoutOf(spec: unknown, width = 600): ChartLayout {
  const reading = readChart(spec);
  assert.ok("chart" in reading, JSON.stringify(reading));
  return layoutChart(reading.chart, width);
}

const bars = (values: number[]): unknown => ({
  mark: "bar",
  data: { values: values.map((y, x) => ({ x: `P${String(x)}`, y })) },
  encoding: { x: { field: "x" }, y: { field: "y" } },
});

const near = (a: number, b: number): void => {
  assert.ok(Math.abs(a - b) < 0.001, `${String(a)} is not ${String(b)}`);
};

test("positive bars rise from a baseline at the bottom of the plot", () => {
  const layout = layoutOf(bars([10, 20, 40]));
  near(layout.baselineY, layout.plotBottom);
  const [low, , high] = layout.bars;
  assert.ok(low !== undefined && high !== undefined);
  assert.ok(high.h > low.h);
  near(low.y + low.h, layout.baselineY);
  assert.equal(layout.ticks[0]?.label, "40");
  assert.equal(layout.ticks.at(-1)?.label, "0");
});

test("negative bars hang below the baseline, rounded at their far end", () => {
  const layout = layoutOf(bars([30, -10, 20]));
  const negative = layout.bars[1];
  assert.ok(negative !== undefined);
  near(negative.y, layout.baselineY);
  assert.equal(negative.round, "bottom");
  assert.ok(layout.baselineY < layout.plotBottom);
});

test("every bar stays inside the plot and crowded labels are thinned", () => {
  const layout = layoutOf(
    bars(Array.from({ length: 30 }, (_, n) => n - 9)),
    400,
  );
  for (const bar of layout.bars) {
    assert.ok(bar.x >= layout.plotLeft && bar.x + bar.w <= layout.width);
    assert.ok(bar.y >= layout.plotTop - 0.001);
    assert.ok(bar.y + bar.h <= layout.plotBottom + 1);
  }
  assert.ok(layout.xTicks.length < 30);
  assert.equal(layout.labels.length, 0);
});

const two = [
  { q: "Q1", n: 3, who: "a" },
  { q: "Q1", n: 5, who: "b" },
];
const split = (stack: "zero" | null): unknown => ({
  mark: "bar",
  data: { values: two },
  encoding: {
    x: { field: "q" },
    y: { field: "n", stack },
    color: { field: "who" },
  },
});

test("stacked bars sit on each other and grouped bars sit side by side", () => {
  const [lower, upper] = layoutOf(split("zero")).bars;
  assert.ok(lower !== undefined && upper !== undefined);
  near(upper.y + upper.h, lower.y);
  assert.deepEqual([lower.round, upper.round], ["none", "top"]);
  const [left, right] = layoutOf(split(null)).bars;
  assert.ok(left !== undefined && right !== undefined);
  assert.ok(left.x + left.w < right.x);
});

test("a line can zoom in on its values instead of starting at zero", () => {
  const spec = (zero: boolean): unknown => ({
    mark: "line",
    data: {
      values: [
        { x: 1, y: 980 },
        { x: 2, y: 1000 },
      ],
    },
    encoding: { x: { field: "x" }, y: { field: "y", scale: { zero } } },
  });
  assert.equal(layoutOf(spec(true)).low, 0);
  assert.ok(layoutOf(spec(false)).low >= 975);
});

test("a fixed rule crosses the whole plot at its value", () => {
  const layout = layoutOf({
    data: { values: two },
    encoding: { x: { field: "q" }, y: { field: "n" } },
    layer: [{ mark: "bar" }, { mark: "rule", encoding: { y: { datum: 4 } } }],
  });
  const rule = layout.rules[0];
  assert.ok(rule !== undefined);
  assert.deepEqual([rule.x1, rule.x2], [layout.plotLeft, layout.plotRight]);
  assert.equal(rule.y1, rule.y2);
});
