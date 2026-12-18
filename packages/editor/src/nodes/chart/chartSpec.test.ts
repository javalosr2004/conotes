import assert from "node:assert/strict";
import { test } from "node:test";
import { readChart } from "./chartSpec";
import type { Chart } from "./chartSpec";

const values = [
  { day: "2026-03-01", loss: 2.1, run: "a" },
  { day: "2026-03-02", loss: 1.4, run: "b" },
];
const xy = { x: { field: "day" }, y: { field: "loss" } };

function chartOf(spec: unknown): Chart {
  const reading = readChart(spec);
  assert.ok("chart" in reading, JSON.stringify(reading));
  return reading.chart;
}

function problemOf(spec: unknown): string {
  const reading = readChart(spec);
  assert.ok("problem" in reading);
  return reading.problem;
}

test("the x scale follows the data, and bars always get one slot each", () => {
  const spec = { mark: "line", data: { values }, encoding: xy };
  assert.equal(chartOf(spec).xScale, "time");
  assert.equal(chartOf({ ...spec, mark: "bar" }).xScale, "band");
  const numbers = { values: [{ day: 1, loss: 2 }] };
  assert.equal(chartOf({ ...spec, data: numbers }).xScale, "linear");
  const nominal = { ...xy, x: { field: "day", type: "nominal" } };
  assert.equal(chartOf({ ...spec, encoding: nominal }).xScale, "band");
});

test("color splits the rows into series, stacked for bars unless turned off", () => {
  const encoding = { ...xy, color: { field: "run" } };
  const chart = chartOf({ mark: "bar", data: { values }, encoding });
  assert.deepEqual(chart.names, ["a", "b"]);
  assert.equal(chart.layers[0]?.stacked, true);
  const beside = { ...encoding, y: { field: "loss", stack: null } };
  const grouped = chartOf({
    mark: "bar",
    data: { values },
    encoding: beside,
  });
  assert.equal(grouped.layers[0]?.stacked, false);
});

test("layers share data and encodings, and a rule can be one fixed value", () => {
  const chart = chartOf({
    data: { values },
    encoding: xy,
    layer: [
      { mark: { type: "line" } },
      { mark: "rule", encoding: { y: { datum: 1.5 } } },
      {
        mark: "text",
        encoding: { y: { datum: 1.5 }, text: { datum: "target" } },
      },
    ],
  });
  const rows = chart.layers[1]?.series.flatMap((series) => series.rows) ?? [];
  assert.deepEqual(
    rows.map(({ x, y }) => [x, y]),
    [[null, 1.5]],
  );
  assert.equal(chart.layers[2]?.series[0]?.rows[0]?.text, "target");
});

test("charts written in the old shape still read, repeated labels included", () => {
  const chart = chartOf({
    type: "bar",
    title: "Sales",
    unit: "$",
    data: [
      { label: "May", value: 3 },
      { label: "May", value: 4 },
    ],
  });
  assert.equal(chart.title, "Sales");
  assert.deepEqual(
    chart.categories.map((item) => item.label),
    ["May", "May"],
  );
});

test("a chart beyond the native marks is handed on, never drawn wrong", () => {
  const spec = { mark: "line", data: { values }, encoding: xy };
  const loss = (more: object): object => ({
    ...spec,
    encoding: { ...xy, y: { field: "loss", ...more } },
  });
  const many = Array.from({ length: 9 }, (_, n) => ({
    day: 1,
    loss: n,
    run: n,
  }));
  const beyond = [
    { ...spec, mark: "arc" },
    { ...spec, transform: [] },
    loss({ scale: { type: "log" } }),
    loss({ scale: { domain: [1, 2] } }),
    loss({ aggregate: "mean" }),
    { ...spec, encoding: { x: xy.y, y: xy.x } },
    {
      ...spec,
      data: { values: many },
      encoding: { ...xy, color: { field: "run" } },
    },
  ];
  for (const each of beyond) {
    assert.ok("beyond" in readChart(each), JSON.stringify(each));
  }
});

test("a chart that can't be drawn says what it needs", () => {
  const spec = { mark: "line", data: { values }, encoding: xy };
  assert.match(problemOf({ ...spec, encoding: { x: xy.x } }), /needs a y/);
  assert.match(problemOf({}), /needs a mark/);
  const linked = { url: "https://example.com/a.csv" };
  assert.match(problemOf({ ...spec, data: linked }), /data\.values/);
  const nested = { hconcat: [{ ...spec, data: { sequence: { stop: 9e9 } } }] };
  assert.match(problemOf(nested), /data\.values/);
});
