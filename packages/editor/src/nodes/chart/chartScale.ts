import type { Chart, Layer, Row } from "./chartSpec";
import { compactNumber, timeTicks, wrapLabel } from "./chartText";

export interface XTick {
  key: string;
  x: number;
  lines: string[];
  opacity: number;
}

export interface Frame {
  plotLeft: number;
  plotRight: number;
  slot: number;
  xOf: (x: Row["x"]) => number;
}

const gutter = 44;
const labelSlot = 56;
const charWidth = 6.6;
const inset = 14;

export function niceStep(range: number, count: number): number {
  const raw = range / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const nice = [1, 2, 2.5, 5].find((step) => raw / power <= step) ?? 10;
  return nice * power;
}

export function scaleBounds(
  values: readonly number[],
  fromZero: boolean,
): { low: number; high: number; step: number } {
  let min = fromZero ? 0 : (values[0] ?? 0);
  let max = min;
  for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (min === max) return { low: min, high: min + 1, step: 0.25 };
  const step = niceStep(max - min, 4);
  return {
    low: Math.floor(min / step + 1e-9) * step,
    high: Math.ceil(max / step - 1e-9) * step,
    step,
  };
}

export type Stacks = Map<Row, [number, number]>;

export function stackLayer(layer: Layer, stacks: Stacks): void {
  const up = new Map<string, number>();
  const down = new Map<string, number>();
  for (const series of layer.series) {
    for (const row of series.rows) {
      const value = row.y ?? 0;
      const side = value >= 0 ? up : down;
      const from = side.get(row.key) ?? 0;
      side.set(row.key, from + value);
      stacks.set(row, [from, from + value]);
    }
  }
}

function xDomain(chart: Chart): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const layer of chart.layers) {
    for (const { rows } of layer.series) {
      for (const { x } of rows) {
        if (typeof x !== "number") continue;
        min = Math.min(min, x);
        max = Math.max(max, x);
      }
    }
  }
  if (min > max) return [0, 1];
  return min === max ? [min - 1, max + 1] : [min, max];
}

export function frameFor(chart: Chart, width: number): Frame {
  const plotLeft = gutter;
  const plotRight = width;
  if (chart.xScale === "band") {
    const index = new Map(chart.categories.map((item, at) => [item.key, at]));
    const slot = (plotRight - plotLeft) / Math.max(1, chart.categories.length);
    return {
      plotLeft,
      plotRight,
      slot,
      xOf: (x) => plotLeft + slot * ((index.get(String(x)) ?? 0) + 0.5),
    };
  }
  const [min, max] = xDomain(chart);
  const reach = plotRight - plotLeft - inset * 2;
  return {
    plotLeft,
    plotRight,
    slot: reach,
    xOf: (x) =>
      plotLeft + inset + ((Number(x ?? min) - min) / (max - min)) * reach,
  };
}

export function xTicksFor(chart: Chart, frame: Frame, width: number): XTick[] {
  const tick = (key: string, x: Row["x"], lines: string[]): XTick => ({
    key,
    x: frame.xOf(x),
    lines,
    opacity: 1,
  });
  if (chart.xScale === "band") {
    const stride = Math.max(1, Math.ceil(labelSlot / frame.slot));
    const maxChars = Math.floor((frame.slot * stride - 8) / charWidth);
    return chart.categories.flatMap(({ key, label }, index) =>
      index % stride === 0 ? [tick(key, key, wrapLabel(label, maxChars))] : [],
    );
  }
  const [min, max] = xDomain(chart);
  const count = Math.max(2, Math.floor(width / 110));
  if (chart.xScale === "time") {
    return timeTicks(min, max, count).map(({ value, label }) =>
      tick(String(value), value, [label]),
    );
  }
  const step = niceStep(max - min, count);
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  return Array.from({ length: last - first + 1 }, (_, index) => {
    const value = Number(((first + index) * step).toPrecision(12));
    return tick(String(value), value, [compactNumber(value)]);
  });
}
