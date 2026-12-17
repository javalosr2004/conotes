import "./jobs.css";
import type { JobView } from "@conotes/protocol";
import type { ReactElement } from "react";
import { MenuButton } from "../menus/MenuButton";
import { showJobForm } from "../side/panelState";
import { CopyField } from "../team/CopyField";
import { Icon } from "../ui/icons";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { nextRunWords, scheduleWords } from "./scheduleChoice";

const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

function WebhookDetails({ job }: { job: JobView }): ReactElement | null {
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
          <button
            type="button"
            className="button"
            onClick={() => {
              jobs.setWebhook(job.id, true);
            }}
          >
            New address
          </button>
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

export function JobBar({ job }: { job: JobView }): ReactElement {
  const workspace = useWorkspace();
  const { jobs, side } = workspace;
  return (
    <section className="job-bar" aria-label="Job">
      <div className="job-bar-row">
        <Icon name="clock" />
        <p className="job-bar-text" data-paused={job.paused}>
          {statusLine(job)}
        </p>
        {job.paused ? (
          <button
            type="button"
            className="button"
            onClick={() => {
              jobs.pause(job.id, false);
            }}
          >
            Resume
          </button>
        ) : (
          <button
            type="button"
            className="button"
            onClick={() => {
              jobs.runNow(job.id);
            }}
          >
            Run now
          </button>
        )}
        <MenuButton
          label="Job actions"
          className="button icon"
          placement="bottom-end"
          items={[
            {
              id: "edit",
              label: "Edit job",
              icon: "edit",
              onSelect: () => {
                side.update((panel) => showJobForm(panel, job.id));
              },
            },
            job.paused
              ? {
                  id: "run",
                  label: "Run now",
                  icon: "execute",
                  onSelect: () => {
                    jobs.runNow(job.id);
                  },
                }
              : {
                  id: "pause",
                  label: "Pause",
                  icon: "stop",
                  onSelect: () => {
                    jobs.pause(job.id, true);
                  },
                },
            {
              id: "webhook",
              label:
                job.webhookPath === null
                  ? "Turn on webhook"
                  : "Turn off webhook",
              icon: "link",
              onSelect: () => {
                jobs.setWebhook(job.id, job.webhookPath === null);
              },
            },
            {
              id: "delete",
              label: "Stop job, keep chat",
              icon: "trash",
              danger: true,
              onSelect: () => {
                jobs.remove(job.id);
              },
            },
          ]}
        >
          <Icon name="more" />
        </MenuButton>
      </div>
      <WebhookDetails job={job} />
    </section>
  );
}
