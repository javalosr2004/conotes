export interface Cron {
  minutes: ReadonlySet<number>;
  hours: ReadonlySet<number>;
  days: ReadonlySet<number>;
  months: ReadonlySet<number>;
  weekdays: ReadonlySet<number>;
  anyHour: boolean;
  anyDay: boolean;
  anyWeekday: boolean;
}

interface Field {
  label: string;
  low: number;
  high: number;
  names?: readonly string[];
}

const fields: readonly Field[] = [
  { label: "minute", low: 0, high: 59 },
  { label: "hour", low: 0, high: 23 },
  { label: "day of the month", low: 1, high: 31 },
  {
    label: "month",
    low: 1,
    high: 12,
    names: "jan feb mar apr may jun jul aug sep oct nov dec".split(" "),
  },
  {
    label: "day of the week",
    low: 0,
    high: 7,
    names: "sun mon tue wed thu fri sat".split(" "),
  },
];

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;
const lookBackMs = 3 * hourMs;
const searchYears = 8;

function valueOf(text: string, field: Field): number {
  const named = field.names?.indexOf(text.toLowerCase()) ?? -1;
  if (named !== -1) return field.low + named;
  if (!/^\d+$/.test(text))
    throw new Error(`The ${field.label} is not a number`);
  const value = Number(text);
  if (value < field.low || value > field.high) {
    throw new Error(
      `The ${field.label} must be ${String(field.low)} to ${String(field.high)}`,
    );
  }
  return value;
}

function parseField(text: string, field: Field): Set<number> {
  const values = new Set<number>();
  for (const part of text.split(",")) {
    const [range = "", stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1 || !/^\d+$/.test(stepText ?? "1")) {
      throw new Error(`The ${field.label} step must be a whole number above 0`);
    }
    const [startText = "", endText] = range.split("-");
    const start = range === "*" ? field.low : valueOf(startText, field);
    const end =
      range === "*"
        ? field.high
        : endText !== undefined
          ? valueOf(endText, field)
          : stepText === undefined
            ? start
            : field.high;
    if (end < start) {
      throw new Error(`The ${field.label} range runs backwards`);
    }
    for (let value = start; value <= end; value += step) values.add(value);
  }
  return values;
}

export function parseCron(text: string): Cron {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error(
      "A schedule has five fields: minute hour day month weekday",
    );
  }
  const [minutes, hours, days, months, weekdays] = fields.map((field, at) =>
    parseField(parts[at] ?? "", field),
  );
  if (weekdays?.delete(7) === true) weekdays.add(0);
  return {
    minutes: minutes ?? new Set(),
    hours: hours ?? new Set(),
    days: days ?? new Set(),
    months: months ?? new Set(),
    weekdays: weekdays ?? new Set(),
    anyHour: parts[1]?.startsWith("*") ?? false,
    anyDay: parts[2]?.startsWith("*") ?? false,
    anyWeekday: parts[4]?.startsWith("*") ?? false,
  };
}

const formats = new Map<string, Intl.DateTimeFormat>();

function formatFor(timeZone: string): Intl.DateTimeFormat {
  let format = formats.get(timeZone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formats.set(timeZone, format);
  }
  return format;
}

export function isTimeZone(timeZone: string): boolean {
  if (timeZone === "") return false;
  try {
    formatFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

function offsetAt(time: number, timeZone: string): number {
  const parts: Record<string, number> = {};
  for (const part of formatFor(timeZone).formatToParts(time)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  const wall = Date.UTC(
    parts.year ?? 0,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    (parts.hour ?? 0) % 24,
    parts.minute ?? 0,
    parts.second ?? 0,
  );
  return wall - Math.floor(time / 1000) * 1000;
}

function wallOf(time: number, timeZone: string): number {
  return time + offsetAt(time, timeZone);
}

function instantsOf(wall: number, timeZone: string, both: boolean): number[] {
  const early = offsetAt(wall - dayMs, timeZone);
  const late = offsetAt(wall + dayMs, timeZone);
  const found = [...new Set([early, late])]
    .map((offset) => wall - offset)
    .filter((time) => wallOf(time, timeZone) === wall)
    .sort((a, b) => a - b);
  if (found.length > 0) return both ? found : found.slice(0, 1);
  let before = wall - late;
  let after = wall - early;
  while (after - before > minuteMs) {
    const middle =
      before + Math.floor((after - before) / 2 / minuteMs) * minuteMs;
    if (offsetAt(middle, timeZone) === late) after = middle;
    else before = middle;
  }
  return [after];
}

function dayMatches(cron: Cron, date: Date): boolean {
  const day = cron.days.has(date.getUTCDate());
  const weekday = cron.weekdays.has(date.getUTCDay());
  return cron.anyDay || cron.anyWeekday ? day && weekday : day || weekday;
}

function nextWall(cron: Cron, from: number, until: number): number | null {
  let wall = Math.ceil(from / minuteMs) * minuteMs;
  while (wall <= until) {
    const date = new Date(wall);
    const [year, month, day, hour] = [
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      date.getUTCHours(),
    ];
    if (!cron.months.has(month + 1)) {
      wall = Date.UTC(year, month + 1, 1);
    } else if (!dayMatches(cron, date)) {
      wall = Date.UTC(year, month, day + 1);
    } else if (!cron.hours.has(hour)) {
      wall = Date.UTC(year, month, day, hour + 1);
    } else if (!cron.minutes.has(date.getUTCMinutes())) {
      wall += minuteMs;
    } else {
      return wall;
    }
  }
  return null;
}

export function nextRun(
  cron: Cron,
  timeZone: string,
  after: number,
): number | null {
  const limit = wallOf(after, timeZone) + searchYears * 366 * dayMs;
  let best: number | null = null;
  let stopAt = limit;
  for (
    let wall = nextWall(cron, wallOf(after, timeZone) - lookBackMs, limit);
    wall !== null && wall <= stopAt;
    wall = nextWall(cron, wall + minuteMs, stopAt)
  ) {
    for (const time of instantsOf(wall, timeZone, cron.anyHour)) {
      if (time > after && (best === null || time < best)) {
        best = time;
        stopAt = Math.min(stopAt, wall + lookBackMs);
      }
    }
  }
  return best;
}
