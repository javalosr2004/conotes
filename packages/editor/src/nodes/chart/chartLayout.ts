import { frameFor, scaleBounds, stackLayer, xTicksFor } from "./chartScale";
import type { Frame, Stacks, XTick } from "./chartScale";
import { colorSlot } from "./chartSpec";
import type { Chart, Layer, Row } from "./chartSpec";
import { compactNumber, formatValue } from "./chartText";

export interface ChartTick {
  y: number;
  value: number;
  label: string;
}

export interface Bar {
  key: string;
  slot: number;
  x: number;
  y: number;
  w: number;
  h: number;
  round: "top" | "bottom" | "none";
}

export interface Dot {
  key: string;
  series: string;
  slot: number;
  x: number;
  y: number;
}

export interface PathPoint {
  key: string;
  x: number;
  y: number;
  base: number;
}

export interface Path {
  key: string;
  slot: number;
  area: boolean;
  points: PathPoint[];
}

export interface Rule {
  key: string;
  slot: number | null;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Label {
  key: string;
  x: number;
  y: number;
  text: string;
  opacity: number;
}

export interface Column {
  key: string;
  x: number;
}

export interface ChartLayout {
  low: number;
  high: number;
  width: number;
  height: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  baselineY: number;
  labelY: number;
  ticks: ChartTick[];
  xTicks: XTick[];
  bars: Bar[];
  dots: Dot[];
  paths: Path[];
  rules: Rule[];
  labels: Label[];
  columns: Column[];
}

interface Place {
  chart: Chart;
  layout: ChartLayout;
  frame: Frame;
  stacks: Stacks;
  yOf: (value: number) => number;
}

const plotTop = 22;
const lineHeight = 14;
const maxBar = 48;
const barGap = 2;
const maxLineDots = 24;

function span(layer: Layer, row: Row, stacks: Stacks): [number, number] {
  const stacked = stacks.get(row);
  if (stacked !== undefined) return stacked;
  const y = row.y ?? row.y2 ?? 0;
  const fromZero = layer.mark === "bar" || layer.mark === "area";
  return [row.y2 ?? (fromZero ? 0 : y), y];
}

function inOrder(chart: Chart, rows: Row[]): Row[] {
  if (chart.xScale !== "band") {
    return rows.toSorted((a, b) => Number(a.x) - Number(b.x));
  }
  const order = new Map(chart.categories.map((item, at) => [item.key, at]));
  return rows.toSorted(
    (a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0),
  );
}

function placeBars(layer: Layer, prefix: string, place: Place): void {
  const { chart, layout, frame, stacks, yOf } = place;
  const groups = layer.stacked ? 1 : Math.max(1, layer.series.length);
  const total = Math.min(maxBar * groups, frame.slot * 0.7);
  const each = total / groups;
  const gap = groups > 1 ? barGap : 0;
  const single = chart.layers.length === 1 && layer.series.length === 1;
  const outermost = new Map<string, Bar>();
  layer.series.forEach((series, group) => {
    for (const row of series.rows) {
      const [from, to] = span(layer, row, stacks);
      const end = to >= from ? "top" : "bottom";
      const bar: Bar = {
        key: `${prefix}:${series.name}:${row.id}`,
        slot: colorSlot(chart, series.name),
        x:
          frame.xOf(row.x) -
          total / 2 +
          (layer.stacked ? 0 : group * each) +
          gap / 2,
        y: Math.min(yOf(from), yOf(to)),
        w: Math.max(1, each - gap),
        h: Math.max(1, Math.abs(yOf(to) - yOf(from))),
        round: end,
      };
      layout.bars.push(bar);
      if (layer.stacked) {
        const below = outermost.get(`${row.key}:${end}`);
        if (below !== undefined) below.round = "none";
        outermost.set(`${row.key}:${end}`, bar);
      }
      if (single && frame.slot >= 40) {
        layout.labels.push({
          key: bar.key,
          x: bar.x + bar.w / 2,
          y: end === "top" ? bar.y - 7 : bar.y + bar.h + 15,
          text: formatValue(to, chart.unit),
          opacity: 1,
        });
      }
    }
  });
}

function ruleFor(row: Row, { layout, frame, yOf }: Place): Omit<Rule, "key"> {
  const { plotLeft, plotRight, plotBottom } = layout;
  if (row.x === null) {
    const y = yOf(row.y ?? 0);
    return { slot: null, x1: plotLeft, y1: y, x2: plotRight, y2: y };
  }
  const x = frame.xOf(row.x);
  const y1 = row.y === null ? layout.plotTop : yOf(row.y);
  const y2 = row.y === null ? plotBottom : yOf(row.y2 ?? 0);
  return { slot: null, x1: x, y1, x2: x, y2 };
}

function placeSeries(layer: Layer, prefix: string, place: Place): void {
  const { chart, layout, frame, stacks, yOf } = place;
  for (const series of layer.series) {
    const key = `${prefix}:${series.name}`;
    const slot = colorSlot(chart, series.name);
    const points = inOrder(chart, series.rows).map((row) => {
      const [base, top] = span(layer, row, stacks);
      return {
        row,
        key: `${key}:${row.id}`,
        x: row.x === null ? layout.plotRight - 4 : frame.xOf(row.x),
        y: yOf(top),
        base: yOf(base),
      };
    });
    if (layer.mark === "line" || layer.mark === "area") {
      layout.paths.push({
        key,
        slot,
        area: layer.mark === "area",
        points: points.map(({ key, x, y, base }) => ({ key, x, y, base })),
      });
    }
    for (const { row, key: pointKey, x, y } of points) {
      if (
        layer.mark === "point" ||
        (layer.mark === "line" && points.length <= maxLineDots)
      ) {
        layout.dots.push({ key: pointKey, series: key, slot, x, y });
      } else if (layer.mark === "rule") {
        const rule = ruleFor(row, place);
        layout.rules.push({
          ...rule,
          key: pointKey,
          slot: series.name === "" ? null : slot,
        });
      } else if (layer.mark === "text" && row.text !== null) {
        layout.labels.push({
          key: pointKey,
          x,
          y: y - 8,
          text: row.text,
          opacity: 1,
        });
      }
    }
  }
}

function columnsOf(chart: Chart, frame: Frame): Column[] {
  const columns = new Map<string, number>();
  for (const layer of chart.layers) {
    for (const { rows } of layer.series) {
      for (const row of rows) {
        if (row.x !== null) columns.set(row.key, frame.xOf(row.x));
      }
    }
  }
  return [...columns]
    .map(([key, x]) => ({ key, x }))
    .toSorted((a, b) => a.x - b.x);
}

export function layoutChart(chart: Chart, containerWidth: number): ChartLayout {
  const width = Math.max(160, Math.floor(containerWidth));
  const plotBottom = plotTop + Math.min(200, Math.max(128, width * 0.36));
  const stacks: Stacks = new Map();
  for (const layer of chart.layers) {
    if (layer.stacked) stackLayer(layer, stacks);
  }
  const { low, high, step } = scaleBounds(
    chart.layers.flatMap((layer) =>
      layer.series.flatMap(({ rows }) =>
        rows.flatMap((row) => (row.y === null ? [] : span(layer, row, stacks))),
      ),
    ),
    chart.fromZero,
  );
  const yOf = (value: number): number =>
    plotTop + ((high - value) / (high - low)) * (plotBottom - plotTop);
  const frame = frameFor(chart, width);
  const xTicks = xTicksFor(chart, frame, width);
  const lines = Math.max(1, ...xTicks.map((tick) => tick.lines.length));
  const labelY = plotBottom + (low < 0 ? 32 : 18);
  const tickCount = Math.round((high - low) / step);
  const layout: ChartLayout = {
    low,
    high,
    width,
    height: labelY + lineHeight * (lines - 1) + 10,
    plotLeft: frame.plotLeft,
    plotRight: frame.plotRight,
    plotTop,
    plotBottom,
    baselineY: yOf(Math.min(high, Math.max(low, 0))),
    labelY,
    ticks: Array.from({ length: tickCount + 1 }, (_, index) => {
      const value = high - step * index;
      return {
        y: yOf(value),
        value,
        label: compactNumber(Math.abs(value) < step * 1e-9 ? 0 : value),
      };
    }),
    xTicks,
    bars: [],
    dots: [],
    paths: [],
    rules: [],
    labels: [],
    columns: columnsOf(chart, frame),
  };
  const place: Place = { chart, layout, frame, stacks, yOf };
  for (const [index, layer] of chart.layers.entries()) {
    if (layer.mark === "bar") placeBars(layer, String(index), place);
    else placeSeries(layer, String(index), place);
  }
  return layout;
}
