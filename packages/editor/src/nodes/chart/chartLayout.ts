import type { ChartSpec } from "@conotes/protocol";

export interface ChartTick {
  y: number;
  label: string;
}

export interface ChartPoint {
  x: number;
  y: number;
  barX: number;
  barY: number;
  barWidth: number;
  barHeight: number;
  lines: string[];
  value: string;
}

export interface ChartLayout {
  width: number;
  height: number;
  plotLeft: number;
  plotTop: number;
  plotBottom: number;
  baselineY: number;
  labelY: number;
  ticks: ChartTick[];
  points: ChartPoint[];
  showValues: boolean;
}

const gutter = 44;
const plotTop = 22;
const labelSlot = 56;
const charWidth = 6.6;
const lineHeight = 14;

const compactFormat = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumSignificantDigits: 3,
});

export function compactNumber(value: number): string {
  if (value === 0) return "0";
  if (Math.abs(value) >= 1e15 || Math.abs(value) < 0.001) {
    return value.toExponential(1);
  }
  return compactFormat.format(value);
}

export function formatValue(value: number, unit: string): string {
  const number = compactNumber(value);
  if (unit === "") return number;
  return unit === "%" ? `${number}%` : `${number} ${unit}`;
}

export function wrapLabel(label: string, maxChars: number): string[] {
  const limit = Math.max(4, maxChars);
  const words = label.trim().split(/\s+/).filter(Boolean);
  const text = words.join(" ");
  if (text.length <= limit) return [text];
  let first = "";
  let used = 0;
  for (const word of words) {
    const next = first === "" ? word : `${first} ${word}`;
    if (next.length > limit) break;
    first = next;
    used += 1;
  }
  const rest = first === "" ? text.slice(limit) : words.slice(used).join(" ");
  if (first === "") first = text.slice(0, limit);
  const cut = rest.slice(0, limit - 1);
  const space = cut.lastIndexOf(" ");
  const second =
    rest.length > limit
      ? `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`
      : rest;
  return second === "" ? [first] : [first, second];
}

function niceStep(range: number): number {
  const raw = range / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const nice =
    fraction <= 1
      ? 1
      : fraction <= 2
        ? 2
        : fraction <= 2.5
          ? 2.5
          : fraction <= 5
            ? 5
            : 10;
  return nice * power;
}

function scaleBounds(values: readonly number[]): {
  low: number;
  high: number;
  step: number;
} {
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  if (min === max) return { low: 0, high: 1, step: 0.25 };
  const step = niceStep(max - min);
  return {
    low: Math.floor(min / step + 1e-9) * step,
    high: Math.ceil(max / step - 1e-9) * step,
    step,
  };
}

export function shownPoints(
  spec: ChartSpec,
  streaming: boolean,
): ChartSpec["data"] {
  return streaming ? spec.data.slice(0, -1) : spec.data;
}

export function layoutChart(
  spec: ChartSpec,
  containerWidth: number,
  streaming: boolean,
): ChartLayout {
  const data = shownPoints(spec, streaming);
  const width = Math.max(160, Math.floor(containerWidth));
  const plotBottom = plotTop + Math.min(200, Math.max(128, width * 0.36));
  const { low, high, step } = scaleBounds(data.map((point) => point.value));
  const yOf = (value: number): number =>
    plotTop + ((high - value) / (high - low)) * (plotBottom - plotTop);
  const baselineY = yOf(0);
  const slot = (width - gutter) / Math.max(1, data.length);
  const stride = Math.max(1, Math.ceil(labelSlot / slot));
  const barWidth = Math.min(48, slot * 0.6);
  const maxChars = Math.floor((slot * stride - 8) / charWidth);
  const points = data.map(({ label, value }, index) => {
    const x = gutter + slot * (index + 0.5);
    const y = yOf(value);
    return {
      x,
      y,
      barX: x - barWidth / 2,
      barY: Math.min(y, baselineY),
      barWidth,
      barHeight: Math.abs(y - baselineY),
      lines: index % stride === 0 ? wrapLabel(label, maxChars) : [],
      value: formatValue(value, spec.unit),
    };
  });
  const tickCount = Math.round((high - low) / step);
  const ticks = Array.from({ length: tickCount + 1 }, (_, index) => {
    const value = high - step * index;
    return {
      y: yOf(value),
      label: compactNumber(Math.abs(value) < step * 1e-9 ? 0 : value),
    };
  });
  const lines = Math.max(1, ...points.map((point) => point.lines.length));
  const labelY = plotBottom + (low < 0 ? 32 : 18);
  return {
    width,
    height: labelY + lineHeight * (lines - 1) + 10,
    plotLeft: gutter,
    plotTop,
    plotBottom,
    baselineY,
    labelY,
    ticks,
    points,
    showValues: slot >= 40,
  };
}
