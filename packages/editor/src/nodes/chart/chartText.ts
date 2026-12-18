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

const hour = 3_600_000;
const day = 24 * hour;
const month = 30 * day;

const dateFormat = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
  new Intl.DateTimeFormat("en", { timeZone: "UTC", ...options });

const hours = dateFormat({ month: "short", day: "numeric", hour: "numeric" });
const days = dateFormat({ month: "short", day: "numeric" });
const months = dateFormat({ month: "short", year: "numeric" });
const years = dateFormat({ year: "numeric" });

const fixedSteps = [1, 3, 6, 12, 24, 48, 168, 336].map((n) => n * hour);
const monthSteps = [1, 3, 6, 12, 24, 60, 120, 240, 600, 1200];

export interface TimeTick {
  value: number;
  label: string;
}

export function timeTicks(min: number, max: number, count: number): TimeTick[] {
  const ticks: TimeTick[] = [];
  const wholeDays = min % day === 0 && max % day === 0;
  const fixed = fixedSteps.find(
    (step) => (max - min) / step <= count && (step >= day || !wholeDays),
  );
  if (fixed !== undefined) {
    const format = fixed < day ? hours : days;
    for (let at = Math.ceil(min / fixed) * fixed; at <= max; at += fixed) {
      ticks.push({ value: at, label: format.format(at) });
    }
    return ticks;
  }
  const step =
    monthSteps.find((n) => (max - min) / (n * month) <= count) ?? 2400;
  const start = new Date(min);
  const from = start.getUTCFullYear() * 12 + start.getUTCMonth();
  const format = step < 12 ? months : years;
  for (let at = Math.ceil(from / step) * step; ; at += step) {
    const value = Date.UTC(Math.floor(at / 12), at % 12);
    if (value > max) return ticks;
    if (value >= min) ticks.push({ value, label: format.format(value) });
  }
}

const exactDate = dateFormat({
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function dateText(time: number): string {
  return time % day === 0
    ? exactDate.format(time)
    : `${exactDate.format(time)}, ${dateFormat({ timeStyle: "short" }).format(time)}`;
}
