import { colorSlot } from "./chartSpec";
import type { Chart, Row } from "./chartSpec";
import { compactNumber, dateText, formatValue } from "./chartText";

export interface ReadingColumn {
  name: string;
  slot: number;
}

export interface ReadingRow {
  key: string;
  label: string;
  values: (string | null)[];
}

export interface Readings {
  columns: ReadingColumn[];
  rows: ReadingRow[];
}

function valueText(row: Row, unit: string): string {
  const value = row.y === null ? "" : formatValue(row.y, unit);
  return row.y2 === null ? value : `${formatValue(row.y2, unit)} – ${value}`;
}

export function readingsOf(chart: Chart): Readings {
  const columns: ReadingColumn[] = [];
  const texts = new Map<string, string[][]>();
  const places = new Map<string, number>();
  const labels = new Map(
    chart.categories.map((item, index) => {
      places.set(item.key, index);
      return [item.key, item.label];
    }),
  );
  for (const layer of chart.layers) {
    if (layer.mark === "rule" || layer.mark === "text") continue;
    for (const series of layer.series) {
      const at = columns.length;
      columns.push({
        name: series.name || chart.yTitle || "Value",
        slot: colorSlot(chart, series.name),
      });
      for (const row of series.rows) {
        if (typeof row.x === "number") {
          places.set(row.key, row.x);
          labels.set(
            row.key,
            chart.xScale === "time" ? dateText(row.x) : compactNumber(row.x),
          );
        }
        const cells = texts.get(row.key) ?? [];
        (cells[at] ??= []).push(valueText(row, chart.unit));
        texts.set(row.key, cells);
      }
    }
  }
  const place = (key: string): number => places.get(key) ?? 0;
  return {
    columns,
    rows: [...texts]
      .toSorted(([a], [b]) => place(a) - place(b))
      .map(([key, cells]) => ({
        key,
        label: labels.get(key) ?? key,
        values: columns.map((_, at) => cells[at]?.join(", ") ?? null),
      })),
  };
}
