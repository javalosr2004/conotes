import assert from "node:assert/strict";
import { test } from "node:test";
import { partialChartSpec } from "./partialChart";

const whole =
  '{"type":"line","title":"Loss","unit":"","data":[{"label":"1","value":2.1},{"label":"2","value":1.4}]}';

test("a chart being written shows only the points that are complete", () => {
  assert.equal(partialChartSpec('{"type":"line","title":"Lo'), null);
  assert.deepEqual(partialChartSpec(whole.slice(0, whole.indexOf("},") + 1)), {
    type: "line",
    title: "Loss",
    unit: "",
    data: [{ label: "1", value: 2.1 }],
  });
  const halfNumber = whole.slice(0, whole.lastIndexOf("1.4") + 2);
  assert.equal(partialChartSpec(halfNumber)?.data.length, 1);
  assert.equal(partialChartSpec(whole)?.data.length, 2);
});

test("a chart missing its title or unit still draws", () => {
  assert.equal(
    partialChartSpec('{"type":"bar","data":[{"label":"a","value":1}]}')?.title,
    "",
  );
});

test("braces inside labels do not end a point early", () => {
  const text =
    '{"type":"bar","title":"t","unit":"","data":[{"label":"a}","value":1},{"label":"b]","val';
  assert.deepEqual(partialChartSpec(text)?.data, [{ label: "a}", value: 1 }]);
});
