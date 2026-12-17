import { isTimeZone, nextRunWords } from "@conotes/core";
import type { Repeat } from "@conotes/core";
import type { JobView } from "@conotes/protocol";

export {
  draftOf,
  nextRunWords,
  scheduleOf,
  scheduleWords,
  weekdayNames,
} from "@conotes/core";
export type { Repeat, ScheduleDraft } from "@conotes/core";

export const repeatChoices: { value: Repeat; label: string }[] = [
  { value: "never", label: "Only when started" },
  { value: "hourly", label: "Every hour" },
  { value: "daily", label: "Every day" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "Every week" },
  { value: "custom", label: "Custom (cron)" },
];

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
