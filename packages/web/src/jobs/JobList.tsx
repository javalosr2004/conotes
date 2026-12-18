import "./jobs.css";
import type { ChatSummary, JobView } from "@conotes/protocol";
import type { ReactElement } from "react";
import { signInWait, waitingFor } from "../agents/agentChoice";
import type { AgentsState } from "../agents/agentsState";
import { useAgents } from "../agents/useAgents";
import { statusText } from "../chat/ChatList";
import { showChat, showJobForm } from "../side/panelState";
import { Icon } from "../ui/icons";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { browserZone, nextRunWords, scheduleWords } from "./scheduleChoice";
import { useJobs, useMayAddJobs } from "./useJobs";

const viewerZone = browserZone();

function runText(
  job: JobView,
  chat: ChatSummary | undefined,
  runtimes: AgentsState["runtimes"],
  now: Date,
): string {
  if (chat !== undefined && chat.status !== "idle") {
    return statusText(
      chat,
      waitingFor(runtimes, chat.agent),
      signInWait(runtimes, chat.agent) !== null,
      now,
    );
  }
  const next = job.paused
    ? "Paused"
    : job.nextRunAt === null
      ? null
      : `Next ${nextRunWords(job.nextRunAt, now.getTime(), viewerZone)}`;
  const last =
    chat === undefined || chat.updatedAt === chat.createdAt
      ? "Not run yet"
      : `Last active ${statusText(chat, null, false, now)}`;
  return next === null ? last : `${next} · ${last}`;
}

export function JobList(): ReactElement {
  const workspace = useWorkspace();
  const jobs = useJobs((state) => state.jobs);
  const chats = useAgents((state) => state.chats);
  const runtimes = useAgents((state) => state.runtimes);
  const mayAddJobs = useMayAddJobs();
  const now = new Date();
  const sorted = [...jobs.values()].toSorted((a, b) =>
    a.name.localeCompare(b.name),
  );
  return (
    <div className="chat-list-view">
      <div className="chat-head">
        <h2 className="visually-hidden">Jobs</h2>
        {mayAddJobs && (
          <button
            type="button"
            className="button"
            onClick={() => {
              workspace.side.update((panel) => showJobForm(panel, null));
            }}
          >
            <Icon name="plus" />
            New job
          </button>
        )}
      </div>
      {sorted.length === 0 ? (
        <p className="chat-list-empty">
          No jobs yet. A job gives an agent the same instructions on a schedule
          or when a webhook calls it.
        </p>
      ) : (
        <ul className="chat-list" aria-label="Jobs">
          {sorted.map((job) => {
            const chat = chats.get(job.chatId);
            const busy =
              chat?.status === "running" || chat?.status === "asking";
            return (
              <li key={job.id}>
                <button
                  type="button"
                  className="chat-row"
                  onClick={() => {
                    workspace.side.update((panel) =>
                      showChat(panel, job.chatId),
                    );
                  }}
                >
                  <span className="chat-row-title">{job.name}</span>
                  <span className="chat-row-meta">
                    {scheduleWords(job.schedule, viewerZone)}
                  </span>
                  <span className="chat-row-meta" data-status={chat?.status}>
                    {busy && <WorkingDots />}
                    {runText(job, chat, runtimes, now)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
