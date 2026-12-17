import "./jobs.css";
import type { AgentChoice } from "@conotes/protocol";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement, SyntheticEvent } from "react";
import { defaultChoice } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { AgentPicker } from "../chat/AgentPicker";
import { showChat } from "../side/panelState";
import { Icon } from "../ui/icons";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { browserZone, draftOf, scheduleOf } from "./scheduleChoice";
import { ScheduleFields, scheduleProblem } from "./ScheduleFields";
import { fieldsProblem } from "./jobs";
import { useJobs } from "./useJobs";

const viewerZone = browserZone();

export function JobForm({ jobId }: { jobId: string | null }): ReactElement {
  const workspace = useWorkspace();
  const { jobs, side } = workspace;
  const id = useId();
  const job = useJobs((state) =>
    jobId === null ? null : (state.jobs.get(jobId) ?? null),
  );
  const agentsState = useAgents((all) => all);
  const [name, setName] = useState(job?.name ?? "");
  const [prompt, setPrompt] = useState(job?.prompt ?? "");
  const [agent, setAgent] = useState<AgentChoice | null>(null);
  const [draft, setDraft] = useState(() =>
    draftOf(job?.schedule ?? null, viewerZone),
  );
  const [webhook, setWebhook] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const refusal = useJobs((state) =>
    sent === null ? null : (state.refused.get(sent) ?? null),
  );
  const created = useJobs((state) =>
    sent === null ? null : (state.jobs.get(sent) ?? null),
  );
  const firstJob = useRef(created);
  const nameField = useRef<HTMLInputElement>(null);
  const chosen = agent ?? defaultChoice(agentsState);

  useEffect(() => {
    nameField.current?.focus();
  }, []);

  useEffect(() => {
    if (created === null || created === firstJob.current) return;
    side.update((panel) => showChat(panel, created.chatId));
  }, [created, side]);

  const close = (): void => {
    side.update((panel) => ({ ...panel, jobForm: null }));
  };
  const fields = {
    name: name.trim(),
    prompt: prompt.trim(),
    schedule: scheduleOf(draft),
  };
  const scheduleWrong = scheduleProblem(draft) !== null;
  const problem = scheduleWrong ? null : fieldsProblem(fields);
  const saving = sent !== null && refusal === null;

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    if (scheduleWrong || problem !== null || saving) return;
    if (job !== null) {
      firstJob.current = job;
      jobs.forgetRefusal(job.id);
      jobs.edit(job.id, fields);
      setSent(job.id);
    } else if (chosen !== null) {
      firstJob.current = null;
      setSent(jobs.create(fields, chosen, webhook).jobId);
    }
  };

  return (
    <form
      className="job-form"
      aria-labelledby={`${id}-title`}
      onSubmit={submit}
    >
      <div className="chat-head">
        <button
          type="button"
          className="button icon"
          aria-label="Back"
          title="Back"
          onClick={close}
        >
          <Icon name="back" />
        </button>
        <h2 id={`${id}-title`} className="chat-title">
          {job === null ? "New job" : `Edit “${job.name}”`}
        </h2>
      </div>
      <div className="job-form-body">
        {job === null && (
          <p className="job-intro">
            A job gives an agent the same instructions on a schedule or when a
            webhook calls it. Each run shows up in the job’s chat.
          </p>
        )}
        <label className="field">
          <span className="field-label">Name</span>
          <input
            ref={nameField}
            className="field-input"
            required
            maxLength={80}
            value={name}
            placeholder="Morning digest"
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span className="field-label">Instructions</span>
          <textarea
            className="field-input job-prompt"
            required
            rows={5}
            maxLength={20000}
            value={prompt}
            placeholder="Summarize what changed in Projects/ yesterday and add it to the Daily log page."
            onChange={(event) => {
              setPrompt(event.target.value);
            }}
          />
        </label>
        {job === null && (
          <div className="field">
            <span className="field-label">Agent</span>
            <AgentPicker choice={chosen} onChoose={setAgent} />
          </div>
        )}
        <ScheduleFields
          draft={draft}
          viewerZone={viewerZone}
          onChange={setDraft}
        />
        {job === null && (
          <label className="job-check">
            <input
              type="checkbox"
              checked={webhook}
              onChange={(event) => {
                setWebhook(event.target.checked);
              }}
            />
            <span>
              <span className="permission-label">
                Also start from a webhook
              </span>
              <span className="permission-detail">
                You get a private address other services can call.
              </span>
            </span>
          </label>
        )}
        <p className="field-hint">
          Runs act as you, with your current access to this workspace. If the
          agent’s computer is off, a run waits for it.
        </p>
        {(problem ?? refusal) !== null && (
          <p className="form-error" role="alert">
            {problem ?? refusal}
          </p>
        )}
      </div>
      <div className="job-form-actions">
        <button type="button" className="button" onClick={close}>
          Cancel
        </button>
        <button
          type="submit"
          className="button primary"
          disabled={
            saving || scheduleWrong || problem !== null || chosen === null
          }
        >
          {saving ? "Saving…" : job === null ? "Create job" : "Save"}
        </button>
      </div>
    </form>
  );
}
