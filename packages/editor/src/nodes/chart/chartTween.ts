import type { ChartLayout, ChartPoint } from "./chartLayout";

const lerp = (from: number, to: number, k: number): number =>
  from + (to - from) * k;

export const easeOut = (k: number): number => 1 - (1 - k) ** 4;

function yIn(layout: ChartLayout, value: number): number {
  const span = layout.high - layout.low || 1;
  return (
    layout.plotTop +
    ((layout.high - value) / span) * (layout.plotBottom - layout.plotTop)
  );
}

function entering(
  from: ChartLayout,
  to: ChartLayout,
  point: ChartPoint,
  line: boolean,
): ChartPoint {
  const last = from.points.at(-1);
  if (line && last !== undefined) {
    return { ...point, x: last.x, y: last.y, shown: 0 };
  }
  return {
    ...point,
    shown: 0,
    y: to.baselineY,
    barY: to.baselineY,
    barHeight: 0,
  };
}

function lerpPoint(from: ChartPoint, to: ChartPoint, k: number): ChartPoint {
  return {
    ...to,
    x: lerp(from.x, to.x, k),
    y: lerp(from.y, to.y, k),
    barX: lerp(from.barX, to.barX, k),
    barY: lerp(from.barY, to.barY, k),
    barWidth: lerp(from.barWidth, to.barWidth, k),
    barHeight: lerp(from.barHeight, to.barHeight, k),
    shown: lerp(from.shown, to.shown, k),
  };
}

export function tweenLayout(
  from: ChartLayout,
  to: ChartLayout,
  k: number,
  line: boolean,
): ChartLayout {
  return {
    ...to,
    low: lerp(from.low, to.low, k),
    high: lerp(from.high, to.high, k),
    height: lerp(from.height, to.height, k),
    plotTop: lerp(from.plotTop, to.plotTop, k),
    plotBottom: lerp(from.plotBottom, to.plotBottom, k),
    baselineY: lerp(from.baselineY, to.baselineY, k),
    labelY: lerp(from.labelY, to.labelY, k),
    ticks: to.ticks.map((tick) => ({
      ...tick,
      y: lerp(yIn(from, tick.value), tick.y, k),
    })),
    points: to.points.map((point, index) =>
      lerpPoint(
        from.points[index] ?? entering(from, to, point, line),
        point,
        k,
      ),
    ),
  };
}
