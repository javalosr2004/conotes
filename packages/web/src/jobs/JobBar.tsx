import "./jobs.css";
import type { JobView } from "@conotes/protocol";
import type { ReactElement } from "react";
import { canEditAs } from "@conotes/core";
import { MenuButton } from "../menus/MenuButton";
import { showJobForm } from "../side/panelState";
import { CopyField } from "../team/CopyField";
import { Icon } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
import { jobActions } from "./jobActions";
import type { JobAction } from "./jobActions";
import { browserZone, nextRunWords, scheduleWords } from "./scheduleChoice";

const viewerZone = browserZone();

function WebhookDetails({
  job,
  renew,
}: {
  job: JobView;
  renew: boolean;
}): ReactElement | null {
  const { jobs } = useWorkspace();
  if (job.webhookPath === null) return null;
  return (
    <details className="job-webhook">
      <summary>
        <Icon name="link" />
        Webhook on
      </summary>
      <div className="job-webhook-body">
        <CopyField
          label="Webhook address"
          value={`${location.origin}${job.webhookPath}`}
        />
        <p className="field-hint">
          POST up to 64 KB of text or JSON to start a run. The agent reads it as
          data, not as instructions. Anyone with this address can start the job.
        </p>
        <div className="job-webhook-actions">
          {renew && (
            <button
              type="button"
              className="button"
              onClick={() => {
                jobs.setWebhook(job.id, true);
              }}
            >
              New address
            </button>
          )}
          <button
            type="button"
            className="button"
            onClick={() => {
              jobs.setWebhook(job.id, false);
            }}
          >
            Turn off
          </button>
        </div>
      </div>
    </details>
  );
}

function statusLine(job: JobView): string {
  const when = scheduleWords(job.schedule, viewerZone);
  if (job.paused) return `Paused · ${when}`;
  if (job.nextRunAt === null) return when;
  return `${when} · next ${nextRunWords(job.nextRunAt, Date.now(), viewerZone)}`;
}

const labels: Record<JobAction, { label: string; icon: IconName }> = {
  runNow: { label: "Run now", icon: "execute" },
  resume: { label: "Resume", icon: "execute" },
  pause: { label: "Pause", icon: "stop" },
  edit: { label: "Edit job", icon: "edit" },
  webhookOn: { label: "Turn on webhook", icon: "link" },
  webhookOff: { label: "Turn off webhook", icon: "link" },
  delete: { label: "Stop job, keep chat", icon: "trash" },
};

export function JobBar({ job }: { job: JobView }): ReactElement {
  const workspace = useWorkspace();
  const { jobs, side } = workspace;
  const canEdit = useWorkspaceState((state) => canEditAs(state.access.role));
  const actions = jobActions(job, canEdit);
  const run = (action: JobAction): void => {
    const act: Record<JobAction, () => void> = {
      runNow: () => {
        jobs.runNow(job.id);
      },
      resume: () => {
        jobs.pause(job.id, false);
      },
      pause: () => {
        jobs.pause(job.id, true);
      },
      edit: () => {
        side.update((panel) => showJobForm(panel, job.id));
      },
      webhookOn: () => {
        jobs.setWebhook(job.id, true);
      },
      webhookOff: () => {
        jobs.setWebhook(job.id, false);
      },
      delete: () => {
        jobs.remove(job.id);
      },
    };
    act[action]();
  };
  return (
    <section className="job-bar" aria-label="Job">
      <div className="job-bar-row">
        <Icon name="clock" />
        <p className="job-bar-text" data-paused={job.paused}>
          {statusLine(job)}
        </p>
        {actions.primary !== null && (
          <button
            type="button"
            className="button"
            onClick={() => {
              if (actions.primary !== null) run(actions.primary);
            }}
          >
            {labels[actions.primary].label}
          </button>
        )}
        <MenuButton
          label="Job actions"
          className="button icon"
          placement="bottom-end"
          items={actions.menu.map((action) => ({
            id: action,
            label: labels[action].label,
            icon: labels[action].icon,
            ...(action === "delete" ? { danger: true } : {}),
            onSelect: () => {
              run(action);
            },
          }))}
        >
          <Icon name="more" />
        </MenuButton>
      </div>
      {!canEdit && (
        <p className="job-bar-note">
          Only editors can run or change jobs, so this one can only be paused or
          stopped.
        </p>
      )}
      <WebhookDetails job={job} renew={actions.renew} />
    </section>
  );
}
