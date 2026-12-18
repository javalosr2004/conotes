import { isTimeZone, nextRun, parseCron } from "@conotes/core";
import { scheduleSchema } from "@conotes/protocol";
import { useId, useMemo } from "react";
import type { ReactElement } from "react";
import {
  nextRunWords,
  repeatChoices,
  scheduleOf,
  weekdayNames,
} from "./scheduleChoice";
import type { ScheduleDraft } from "./scheduleChoice";
import { asSentence } from "./jobs";

const minutes = Array.from({ length: 12 }, (_, index) => index * 5);

function zonesWith(current: string): string[] {
  const zones = Intl.supportedValuesOf("timeZone");
  return zones.includes(current) ? zones : [current, ...zones];
}

export function scheduleProblem(draft: ScheduleDraft): string | null {
  const schedule = scheduleOf(draft);
  if (schedule === null) return null;
  const issue = scheduleSchema.safeParse(schedule).error?.issues[0];
  if (issue !== undefined) return asSentence(issue.message);
  if (!isTimeZone(schedule.timeZone)) {
    return `${schedule.timeZone} is not a time zone`;
  }
  try {
    parseCron(schedule.cron);
    return null;
  } catch (error) {
    return error instanceof Error
      ? error.message
      : "That schedule is not valid";
  }
}

function preview(draft: ScheduleDraft, viewerZone: string): string | null {
  const schedule = scheduleOf(draft);
  if (schedule === null || scheduleProblem(draft) !== null) return null;
  const next = nextRun(parseCron(schedule.cron), schedule.timeZone, Date.now());
  return next === null
    ? "This schedule never comes up."
    : `First run ${nextRunWords(new Date(next).toISOString(), Date.now(), viewerZone)}.`;
}

export function ScheduleFields({
  draft,
  viewerZone,
  onChange,
}: {
  draft: ScheduleDraft;
  viewerZone: string;
  onChange: (draft: ScheduleDraft) => void;
}): ReactElement {
  const id = useId();
  const zones = useMemo(() => zonesWith(draft.timeZone), [draft.timeZone]);
  const set = (change: Partial<ScheduleDraft>): void => {
    onChange({ ...draft, ...change });
  };
  const problem = scheduleProblem(draft);
  const next = preview(draft, viewerZone);
  const atTime = ["daily", "weekdays", "weekly"].includes(draft.repeat);
  return (
    <fieldset className="job-schedule">
      <legend className="field-label">Runs</legend>
      <div className="job-schedule-row">
        <select
          className="field-input"
          aria-label="Repeats"
          value={draft.repeat}
          onChange={(event) => {
            const repeat = repeatChoices.find(
              (choice) => choice.value === event.target.value,
            );
            if (repeat !== undefined) set({ repeat: repeat.value });
          }}
        >
          {repeatChoices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
        {draft.repeat === "weekly" && (
          <select
            className="field-input"
            aria-label="Day"
            value={draft.weekday}
            onChange={(event) => {
              set({ weekday: Number(event.target.value) });
            }}
          >
            {weekdayNames.map((name, index) => (
              <option key={name} value={index}>
                on {name}
              </option>
            ))}
          </select>
        )}
        {atTime && (
          <input
            className="field-input"
            type="time"
            aria-label="Time"
            required
            value={draft.time}
            onChange={(event) => {
              set({ time: event.target.value });
            }}
          />
        )}
        {draft.repeat === "hourly" && (
          <select
            className="field-input"
            aria-label="Minute"
            value={draft.minute}
            onChange={(event) => {
              set({ minute: Number(event.target.value) });
            }}
          >
            {minutes.map((minute) => (
              <option key={minute} value={minute}>
                at :{String(minute).padStart(2, "0")}
              </option>
            ))}
          </select>
        )}
      </div>
      {draft.repeat === "custom" && (
        <label className="field">
          <span className="field-label">Cron schedule</span>
          <input
            className="field-input job-cron"
            value={draft.cron}
            spellCheck={false}
            aria-describedby={`${id}-cron`}
            onChange={(event) => {
              set({ cron: event.target.value });
            }}
          />
          <span id={`${id}-cron`} className="field-hint">
            Five fields: minute hour day month weekday
          </span>
        </label>
      )}
      {draft.repeat !== "never" && (
        <label className="field">
          <span className="field-label">Time zone</span>
          <select
            className="field-input"
            value={draft.timeZone}
            onChange={(event) => {
              set({ timeZone: event.target.value });
            }}
          >
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
      )}
      {problem !== null && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      {next !== null && <p className="field-hint">{next}</p>}
      {draft.repeat === "never" && (
        <p className="field-hint">
          Start it from the chat, or from its webhook.
        </p>
      )}
    </fieldset>
  );
}
