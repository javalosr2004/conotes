import type { JobView } from "@conotes/protocol";

export type JobAction =
  | "runNow"
  | "resume"
  | "pause"
  | "edit"
  | "webhookOn"
  | "webhookOff"
  | "delete";

export interface JobActions {
  primary: JobAction | null;
  menu: JobAction[];
  renew: boolean;
}

export function jobActions(
  job: Pick<JobView, "paused" | "webhookPath">,
  canEdit: boolean,
): JobActions {
  const webhook = job.webhookPath === null ? "webhookOn" : "webhookOff";
  if (canEdit) {
    return {
      primary: job.paused ? "resume" : "runNow",
      menu: ["edit", job.paused ? "runNow" : "pause", webhook, "delete"],
      renew: true,
    };
  }
  return {
    primary: job.paused ? null : "pause",
    menu: job.webhookPath === null ? ["delete"] : ["webhookOff", "delete"],
    renew: false,
  };
}
