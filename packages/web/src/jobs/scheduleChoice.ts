import { isTimeZone } from "@conotes/core";
import type { JobView, Schedule } from "@conotes/protocol";

export type Repeat =
  "never" | "hourly" | "daily" | "weekdays" | "weekly" | "custom";

export interface ScheduleDraft {
  repeat: Repeat;
  time: string;
  minute: number;
  weekday: number;
  cron: string;
  timeZone: string;
}

export const repeatChoices: { value: Repeat; label: string }[] = [
  { value: "never", label: "Only when started" },
  { value: "hourly", label: "Every hour" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "Every week" },
  { value: "custom", label: "Custom (cron)" },
];

export const weekdayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const patterns: { repeat: Repeat; pattern: RegExp }[] = [
  { repeat: "hourly", pattern: /^(\d{1,2}) \* \* \* \*$/ },
  { repeat: "daily", pattern: /^(\d{1,2}) (\d{1,2}) \* \* \*$/ },
  { repeat: "weekdays", pattern: /^(\d{1,2}) (\d{1,2}) \* \* 1-5$/ },
  { repeat: "weekly", pattern: /^(\d{1,2}) (\d{1,2}) \* \* ([0-6])$/ },
];

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

export function draftOf(
  schedule: Schedule | null,
  timeZone: string,
): ScheduleDraft {
  const base: ScheduleDraft = {
    repeat: "never",
    time: "09:00",
    minute: 0,
    weekday: 1,
    cron: "0 9 * * 1-5",
    timeZone: schedule?.timeZone ?? timeZone,
  };
  if (schedule === null) return base;
  const cron = schedule.cron.trim().replace(/\s+/g, " ");
  for (const { repeat, pattern } of patterns) {
    const match = pattern.exec(cron);
    if (match === null) continue;
    const minute = Number(match[1]);
    const hour = Number(match[2] ?? 9);
    if (minute > 59 || hour > 23) break;
    return {
      ...base,
      repeat,
      cron,
      minute,
      time: `${twoDigits(hour)}:${twoDigits(minute)}`,
      weekday: Number(match[3] ?? 1),
    };
  }
  return { ...base, repeat: "custom", cron };
}

export function scheduleOf(draft: ScheduleDraft): Schedule | null {
  const [hour = 9, minute = 0] = draft.time.split(":").map(Number);
  const at = `${String(minute)} ${String(hour)}`;
  const cron: Record<Repeat, string | null> = {
    never: null,
    hourly: `${String(draft.minute)} * * * *`,
    daily: `${at} * * *`,
    weekdays: `${at} * * 1-5`,
    weekly: `${at} * * ${String(draft.weekday)}`,
    custom: draft.cron.trim().split(/\s+/).join(" "),
  };
  const chosen = cron[draft.repeat];
  return chosen === null ? null : { cron: chosen, timeZone: draft.timeZone };
}

function clockWords(hour: number, minute: number): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(Date.UTC(2000, 0, 1, hour, minute));
}

export function scheduleWords(
  schedule: Schedule | null,
  viewerZone: string,
): string {
  if (schedule === null) return "Runs when you start it";
  const draft = draftOf(schedule, viewerZone);
  const [hour = 0, minute = 0] = draft.time.split(":").map(Number);
  const at = clockWords(hour, minute);
  const words: Record<Repeat, string> = {
    never: "",
    hourly: `Every hour at :${twoDigits(draft.minute)}`,
    daily: `Every day at ${at}`,
    weekdays: `Weekdays at ${at}`,
    weekly: `Every ${weekdayNames[draft.weekday] ?? "week"} at ${at}`,
    custom: `On schedule ${draft.cron}`,
  };
  const zone =
    schedule.timeZone === viewerZone || draft.repeat === "hourly"
      ? ""
      : `, ${schedule.timeZone} time`;
  return words[draft.repeat] + zone;
}

function dayKey(time: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    dateStyle: "short",
  }).format(time);
}

export function nextRunWords(
  iso: string,
  now: number,
  timeZone: string,
): string {
  const time = Date.parse(iso);
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(time);
  const day = dayKey(time, timeZone);
  if (day === dayKey(now, timeZone)) return `today at ${clock}`;
  if (day === dayKey(now + 86_400_000, timeZone)) return `tomorrow at ${clock}`;
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(time);
  return `${date} at ${clock}`;
}

export function browserZone(
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  return isTimeZone(zone) ? zone : "UTC";
}

export function jobWords(job: JobView): string {
  const zone = browserZone();
  if (job.paused) return "Paused";
  if (job.nextRunAt === null) {
    return job.webhookPath === null ? "Runs when started" : "Runs by webhook";
  }
  return `Next ${nextRunWords(job.nextRunAt, Date.now(), zone)}`;
}
