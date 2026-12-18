import type { ChartLayout, PathPoint } from "./chartLayout";

const lerp = (from: number, to: number, k: number): number =>
  from + (to - from) * k;

export const easeOut = (k: number): number => 1 - (1 - k) ** 4;

function yIn(layout: ChartLayout, value: number): number {
  return (
    layout.plotTop +
    ((layout.high - value) / (layout.high - layout.low)) *
      (layout.plotBottom - layout.plotTop)
  );
}

interface Keyed {
  key: string;
}

function glide<T extends Keyed>(
  from: readonly T[],
  to: readonly T[],
  enter: (item: T, index: number) => T,
  mix: (from: T, to: T) => T,
): T[] {
  const before = new Map(from.map((item) => [item.key, item]));
  return to.map((item, index) =>
    mix(before.get(item.key) ?? enter(item, index), item),
  );
}

export function tweenLayout(
  from: ChartLayout,
  to: ChartLayout,
  k: number,
): ChartLayout {
  const points = (old: readonly PathPoint[], next: readonly PathPoint[]) => {
    const last = old.at(-1);
    return glide(
      old,
      next,
      (point) =>
        last === undefined
          ? { ...point, y: to.baselineY, base: to.baselineY }
          : { ...last, key: point.key },
      (a, b) => ({
        key: b.key,
        x: lerp(a.x, b.x, k),
        y: lerp(a.y, b.y, k),
        base: lerp(a.base, b.base, k),
      }),
    );
  };
  return {
    ...to,
    low: lerp(from.low, to.low, k),
    high: lerp(from.high, to.high, k),
    height: lerp(from.height, to.height, k),
    baselineY: lerp(from.baselineY, to.baselineY, k),
    labelY: lerp(from.labelY, to.labelY, k),
    ticks: to.ticks.map((tick) => ({
      ...tick,
      y: lerp(yIn(from, tick.value), tick.y, k),
    })),
    xTicks: glide(
      from.xTicks,
      to.xTicks,
      (tick) => ({ ...tick, opacity: 0 }),
      (a, b) => ({
        ...b,
        x: lerp(a.x, b.x, k),
        opacity: lerp(a.opacity, b.opacity, k),
      }),
    ),
    bars: glide(
      from.bars,
      to.bars,
      (bar) => ({ ...bar, y: to.baselineY, h: 0 }),
      (a, b) => ({
        ...b,
        x: lerp(a.x, b.x, k),
        y: lerp(a.y, b.y, k),
        w: lerp(a.w, b.w, k),
        h: lerp(a.h, b.h, k),
      }),
    ),
    dots: glide(
      from.dots,
      to.dots,
      (dot) => {
        const last = from.paths
          .find((path) => path.key === dot.series)
          ?.points.at(-1);
        return last === undefined
          ? { ...dot, y: to.baselineY }
          : { ...dot, x: last.x, y: last.y };
      },
      (a, b) => ({ ...b, x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) }),
    ),
    paths: to.paths.map((path) => ({
      ...path,
      points: points(
        from.paths.find((old) => old.key === path.key)?.points ?? [],
        path.points,
      ),
    })),
    rules: glide(
      from.rules,
      to.rules,
      (rule) => rule,
      (a, b) => ({
        ...b,
        x1: lerp(a.x1, b.x1, k),
        y1: lerp(a.y1, b.y1, k),
        x2: lerp(a.x2, b.x2, k),
        y2: lerp(a.y2, b.y2, k),
      }),
    ),
    labels: glide(
      from.labels,
      to.labels,
      (label) => ({ ...label, opacity: 0 }),
      (a, b) => ({
        ...b,
        x: lerp(a.x, b.x, k),
        y: lerp(a.y, b.y, k),
        opacity: lerp(a.opacity, b.opacity, k),
      }),
    ),
  };
}
