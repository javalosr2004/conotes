import assert from "node:assert/strict";
import { test } from "node:test";
import { readPartialChart } from "./partialChart";

const whole =
  '{"title":"Loss","mark":"line","encoding":{"x":{"field":"step"},"y":{"field":"loss"}},"data":{"values":[{"step":"a}","loss":2.1},{"step":"b]","loss":1.4}]}}';

function pointsIn(text: string): number | null {
  const reading = readPartialChart(text);
  if (!("chart" in reading)) return null;
  return reading.chart.layers[0]?.series[0]?.rows.length ?? 0;
}

test("a chart being written shows only its complete points", () => {
  assert.equal(pointsIn(whole.slice(0, whole.indexOf("data"))), null);
  assert.equal(pointsIn(whole.slice(0, whole.indexOf("},{") + 1)), 1);
  assert.equal(pointsIn(whole.slice(0, whole.lastIndexOf("1.4") + 2)), 1);
  assert.equal(pointsIn(whole), 2);
});

test("every point is on screen as soon as it is written", () => {
  let most = 0;
  for (let end = 1; end <= whole.length; end += 1) {
    const points = pointsIn(whole.slice(0, end));
    if (points === null) assert.equal(most, 0);
    else {
      assert.ok(points >= most);
      most = points;
    }
  }
  assert.equal(most, 2);
});
