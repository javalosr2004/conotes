import { z } from "zod";
import { dateText } from "./chartText";

const markKinds = ["line", "bar", "area", "point", "rule", "text"] as const;
export type MarkKind = (typeof markKinds)[number];
export type XScale = "band" | "linear" | "time";

export interface Row {
  id: string;
  key: string;
  x: string | number | null;
  y: number | null;
  y2: number | null;
  text: string | null;
}

export interface Series {
  name: string;
  rows: Row[];
}

export interface Layer {
  mark: MarkKind;
  stacked: boolean;
  series: Series[];
}

export interface Category {
  key: string;
  label: string;
}

export interface Chart {
  title: string;
  xScale: XScale;
  xTitle: string;
  yTitle: string;
  unit: string;
  fromZero: boolean;
  names: string[];
  categories: Category[];
  layers: Layer[];
}

export type ChartReading = { chart: Chart } | { problem: string };

const channel = z.object({
  field: z.string().optional(),
  datum: z.union([z.number(), z.string()]).optional(),
  type: z.enum(["quantitative", "temporal", "nominal", "ordinal"]).optional(),
  title: z.string().nullish(),
  stack: z.union([z.literal("zero"), z.boolean(), z.null()]).optional(),
  scale: z.object({ zero: z.boolean().optional() }).nullish(),
});
type Channel = z.infer<typeof channel>;

const encodingSchema = z.object({
  x: channel.optional(),
  y: channel.optional(),
  y2: channel.optional(),
  color: channel.optional(),
  text: channel.optional(),
});
type Encoding = z.infer<typeof encodingSchema>;

const markSchema = z.union([
  z.enum(markKinds),
  z.object({ type: z.enum(markKinds) }),
]);
const dataSchema = z.object({
  values: z.array(z.record(z.string(), z.unknown())),
});
type Values = z.infer<typeof dataSchema>["values"];

const layerSchema = z.object({
  mark: markSchema,
  encoding: encodingSchema.optional(),
  data: dataSchema.optional(),
});

const specSchema = z.object({
  title: z.union([z.string(), z.object({ text: z.string() })]).optional(),
  mark: markSchema.optional(),
  encoding: encodingSchema.optional(),
  data: dataSchema.optional(),
  layer: z.array(layerSchema).optional(),
});

const oldSchema = z.object({
  type: z.enum(["bar", "line"]),
  title: z.string().optional(),
  unit: z.string().optional(),
  data: z.array(z.object({ label: z.string(), value: z.number() })),
});

const unsupportedTop = [
  "transform",
  "facet",
  "repeat",
  "concat",
  "hconcat",
  "vconcat",
  "params",
  "selection",
];
const channels = ["x", "y", "y2", "color", "text", "tooltip"];
const unsupportedChannelKeys = ["aggregate", "bin", "timeUnit"];
const plainScales = ["linear", "time", "utc", "band", "point", "ordinal"];
const maxSeries = 8;
const datePattern = /^\d{4}-\d{2}(?:-\d{2})?(?:[T ][\d:.]+Z?)?$/;

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? { ...value }
    : {};
}

function unsupportedMark(mark: unknown): string | null {
  const name = typeof mark === "string" ? mark : record(mark).type;
  if (typeof name !== "string") return null;
  return markKinds.some((kind) => kind === name) ? null : name;
}

function unsupportedChannel(value: unknown): string | null {
  const slot = record(value);
  const key = unsupportedChannelKeys.find((item) => item in slot);
  if (key !== undefined) return key;
  const scale = record(slot.scale).type;
  if (typeof scale === "string" && !plainScales.includes(scale)) {
    return `${scale} scale`;
  }
  return typeof slot.stack === "string" && slot.stack !== "zero"
    ? `stack ${slot.stack}`
    : null;
}

function unsupportedIn(raw: unknown): string | null {
  const spec = record(raw);
  const top = unsupportedTop.find((key) => key in spec);
  if (top !== undefined) return top;
  const layers = Array.isArray(spec.layer) ? spec.layer : [];
  for (const part of [spec, ...layers.map(record)]) {
    const mark = unsupportedMark(part.mark);
    if (mark !== null) return mark;
    for (const [name, value] of Object.entries(record(part.encoding))) {
      if (!channels.includes(name)) return name;
      const blocked = unsupportedChannel(value);
      if (blocked !== null) return blocked;
    }
  }
  return null;
}

function fromOld(old: z.infer<typeof oldSchema>): Chart {
  const rows = old.data.map(({ value }, index) => ({
    id: String(index),
    key: String(index),
    x: String(index),
    y: value,
    y2: null,
    text: null,
  }));
  return {
    title: old.title ?? "",
    xScale: "band",
    xTitle: "",
    yTitle: "",
    unit: old.unit ?? "",
    fromZero: true,
    names: [],
    categories: old.data.map(({ label }, index) => ({
      key: String(index),
      label,
    })),
    layers: [{ mark: old.type, stacked: false, series: [{ name: "", rows }] }],
  };
}

function valueOf(
  slot: Channel | undefined,
  item: Record<string, unknown>,
): unknown {
  if (slot === undefined) return undefined;
  return (
    slot.datum ?? (slot.field === undefined ? undefined : item[slot.field])
  );
}

function numberOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function xScaleOf(
  slot: Channel | undefined,
  xs: unknown[],
  bars: boolean,
): XScale {
  if (bars || slot?.type === "nominal" || slot?.type === "ordinal") {
    return "band";
  }
  if (slot?.type === "temporal") return "time";
  if (slot?.type === "quantitative") return "linear";
  if (xs.length > 0 && xs.every((x) => typeof x === "number")) return "linear";
  const dates = xs.every(
    (x) => typeof x === "string" && datePattern.test(x.trim()),
  );
  return xs.length > 0 && dates ? "time" : "band";
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  return value === undefined || value === null ? "" : JSON.stringify(value);
}

function categoryLabel(x: unknown): string {
  if (typeof x === "string" && datePattern.test(x.trim())) {
    const time = Date.parse(x);
    if (!Number.isNaN(time)) return dateText(time);
  }
  return textOf(x);
}

function xValue(raw: unknown, scale: XScale): string | number | null {
  if (raw === undefined || raw === null) return null;
  if (scale === "band") return textOf(raw);
  if (scale === "linear") return numberOf(raw);
  const time = typeof raw === "number" ? raw : Date.parse(textOf(raw));
  return Number.isNaN(time) ? null : time;
}

interface Part {
  mark: MarkKind;
  encoding: Encoding;
  values: Values;
}

function stackedFor(part: Part, named: number): boolean {
  const stack = part.encoding.y?.stack;
  if (stack === null || stack === false) return false;
  if (stack === "zero" || stack === true) return true;
  return (part.mark === "bar" || part.mark === "area") && named > 1;
}

function layerFrom(part: Part, scale: XScale): Layer {
  const { x, y, y2, color, text } = part.encoding;
  const byName = new Map<string, Row[]>();
  for (const item of part.values) {
    const rawX = valueOf(x, item);
    const xv = xValue(rawX, scale);
    const yv = numberOf(valueOf(y, item));
    if ((x !== undefined && xv === null) || (y !== undefined && yv === null)) {
      continue;
    }
    const name = color === undefined ? "" : textOf(valueOf(color, item));
    const label = valueOf(text, item);
    const rows = byName.get(name) ?? [];
    byName.set(name, rows);
    const key = xv === null ? "all" : String(xv);
    const repeats = rows.filter((row) => row.key === key).length;
    rows.push({
      id: `${key}#${String(repeats)}`,
      key,
      x: xv,
      y: yv,
      y2: numberOf(valueOf(y2, item)),
      text: label === undefined ? null : textOf(label),
    });
  }
  const series = [...byName].map(([name, rows]) => ({ name, rows }));
  const named = series.filter((item) => item.name !== "").length;
  return { mark: part.mark, stacked: stackedFor(part, named), series };
}

function missingFrom(part: Part): string | null {
  const { x, y, text } = part.encoding;
  if (part.mark === "rule") {
    return x === undefined && y === undefined ? "an x or a y" : null;
  }
  if (x === undefined && part.mark !== "text") return "an x";
  if (y === undefined) return "a y";
  return part.mark === "text" && text === undefined ? "a text" : null;
}

const markOf = (mark: z.infer<typeof markSchema>): MarkKind =>
  typeof mark === "string" ? mark : mark.type;

type Spec = z.infer<typeof specSchema>;

function partsOf(spec: Spec): Part[] | string {
  const layers: z.infer<typeof layerSchema>[] =
    spec.layer ?? (spec.mark === undefined ? [] : [{ mark: spec.mark }]);
  if (layers.length === 0) {
    return "This chart needs a mark, such as line or bar.";
  }
  const parts: Part[] = [];
  for (const layer of layers) {
    const own = Object.values(layer.encoding ?? {});
    const fixed =
      own.some((slot) => slot?.datum !== undefined) &&
      own.every((slot) => slot?.field === undefined) &&
      (markOf(layer.mark) === "rule" || markOf(layer.mark) === "text");
    const encoding = fixed
      ? (layer.encoding ?? {})
      : { ...spec.encoding, ...layer.encoding };
    const values = fixed ? [{}] : (layer.data ?? spec.data)?.values;
    if (values === undefined) return "This chart needs data.values.";
    const part = { mark: markOf(layer.mark), encoding, values };
    const missing = missingFrom(part);
    if (missing !== null) return `This chart needs ${missing} encoding.`;
    parts.push(part);
  }
  return parts;
}

export function readChart(raw: unknown): ChartReading {
  const old = oldSchema.safeParse(raw);
  if (old.success) return { chart: fromOld(old.data) };
  const blocked = unsupportedIn(raw);
  if (blocked !== null) {
    return {
      problem: `Charts here don't draw "${blocked}" yet. Draw this one as an svg block.`,
    };
  }
  const parsed = specSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      problem: "This chart needs a mark, data.values and an x and y encoding.",
    };
  }
  const parts = partsOf(parsed.data);
  if (typeof parts === "string") return { problem: parts };
  const first = parts[0]?.encoding;
  const xs = parts.flatMap((part) =>
    part.values.map((item) => valueOf(part.encoding.x, item)),
  );
  const scale = xScaleOf(
    first?.x,
    xs.filter((x) => x !== undefined),
    parts.some((part) => part.mark === "bar"),
  );
  const layers = parts.map((part) => layerFrom(part, scale));
  if (layers.every((layer) => layer.series.length === 0)) {
    return {
      problem: parts.some((part) => part.values.length > 0)
        ? "This chart needs numbers on its y axis."
        : "This chart has no data yet.",
    };
  }
  const names = [
    ...new Set(
      layers.flatMap((layer) => layer.series.map((item) => item.name)),
    ),
  ].filter((name) => name !== "");
  if (names.length > maxSeries) {
    return {
      problem: `This chart has ${String(names.length)} series. Keep it to ${String(maxSeries)} and group the rest as "Other".`,
    };
  }
  const categories = new Map<string, string>();
  if (scale === "band") {
    for (const x of xs) {
      if (x !== undefined && x !== null && !categories.has(textOf(x))) {
        categories.set(textOf(x), categoryLabel(x));
      }
    }
  }
  const title = parsed.data.title;
  return {
    chart: {
      title: typeof title === "object" ? title.text : (title ?? ""),
      xScale: scale,
      xTitle: first?.x?.title ?? "",
      yTitle: first?.y?.title ?? "",
      unit: "",
      fromZero:
        parts.some((part) => part.mark === "bar" || part.mark === "area") ||
        parts.every((part) => part.encoding.y?.scale?.zero !== false),
      names,
      categories: [...categories].map(([key, label]) => ({ key, label })),
      layers,
    },
  };
}

export function colorSlot(chart: Chart, name: string): number {
  return Math.max(0, chart.names.indexOf(name)) + 1;
}
