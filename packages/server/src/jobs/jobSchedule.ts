import { isTimeZone, nextRun, parseCron } from "@conotes/core";
import type { ChatState } from "@conotes/core";
import type { JobFile, Schedule } from "@conotes/protocol";
import { RequestError } from "../workspace/requestError";

const minuteMs = 60_000;

export function checkSchedule(schedule: Schedule | null): void {
  if (schedule === null) return;
  if (!isTimeZone(schedule.timeZone)) {
    throw new RequestError(
      "bad-message",
      `${schedule.timeZone} is not a time zone`,
    );
  }
  try {
    parseCron(schedule.cron);
  } catch (error) {
    throw new RequestError(
      "bad-message",
      error instanceof Error ? error.message : "That schedule is unreadable",
    );
  }
}

export function nextSlot(job: JobFile, after: number): number | null {
  if (job.paused || job.schedule === null) return null;
  return nextRun(
    parseCron(job.schedule.cron),
    job.schedule.timeZone,
    Math.max(after, Date.parse(job.since)),
  );
}

export function lastScheduled(chat: ChatState | null, jobId: string): number {
  let last = 0;
  for (const turn of chat?.turns ?? []) {
    const trigger = turn.trigger;
    if (
      trigger.kind === "job" &&
      trigger.jobId === jobId &&
      trigger.scheduledFor !== null
    ) {
      last = Math.max(last, Date.parse(trigger.scheduledFor));
    }
  }
  return last;
}

export function coveredUntil(job: JobFile, slot: number, now: number): number {
  const following = nextSlot(job, slot);
  return following !== null && following <= now
    ? Math.floor(now / minuteMs) * minuteMs
    : slot;
}

export function isBusy(chat: ChatState | null): boolean {
  return (chat?.turns ?? []).some(
    (turn) => turn.status === "queued" || turn.status === "running",
  );
}

export function waitingRuns(chat: ChatState | null): number {
  return (chat?.turns ?? []).filter((turn) => turn.status === "queued").length;
}
