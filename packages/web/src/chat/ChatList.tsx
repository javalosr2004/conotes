import type { ChatSummary } from "@conotes/protocol";
import type { ReactElement } from "react";
import { agentName, signInWait, waitingFor } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { jobWords } from "../jobs/scheduleChoice";
import { useJobs } from "../jobs/useJobs";
import { showChat } from "../side/panelState";
import { useSide } from "../side/useSide";
import { Icon } from "../ui/icons";
import { WorkingDots } from "../ui/WorkingDots";
import { entryById } from "../workspace/pageTree";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
import { useInbox } from "../inbox/inboxState";

const timeFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

export function statusText(
  chat: ChatSummary,
  waiting: string | null,
  signingIn: boolean,
  now: Date,
): string {
  switch (chat.status) {
    case "running":
      return signingIn ? "Waiting for sign-in" : "Working";
    case "asking":
      return "Needs your answer";
    case "queued":
      return waiting === null ? "Queued" : `Waiting for ${waiting}`;
    case "idle": {
      const updated = new Date(chat.updatedAt);
      return updated.toDateString() === now.toDateString()
        ? updated.toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit",
          })
        : timeFormat.format(updated);
    }
  }
}

function MentionPlace({ pageId }: { pageId: string }): ReactElement {
  const title = useWorkspaceState((state) => entryById(state, pageId)?.title);
  return <>Mention on {title ?? "a page that is gone"} · </>;
}

export function ChatList(): ReactElement {
  const workspace = useWorkspace();
  const chats = useAgents((state) => state.chats);
  const jobs = useJobs((state) => state.jobs);
  const jobByChat = new Map([...jobs.values()].map((job) => [job.chatId, job]));
  const runtimes = useAgents((state) => state.runtimes);
  const current = useSide((panel) => panel.chatId);
  const unread = useInbox((inbox) => inbox.chats);
  const now = new Date();
  const sorted = [...chats.values()].toSorted((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  const open = (chatId: string | null): void => {
    workspace.side.update((panel) => showChat(panel, chatId));
  };
  return (
    <div className="chat-list-view">
      <div className="chat-head">
        <h2 className="visually-hidden">Chats</h2>
        <button
          type="button"
          className="button"
          onClick={() => {
            open(null);
          }}
        >
          <Icon name="plus" />
          New chat
        </button>
      </div>
      {sorted.length === 0 ? (
        <p className="chat-list-empty">No chats yet.</p>
      ) : (
        <ul className="chat-list" aria-label="Chats">
          {sorted.map((chat) => {
            const job = jobByChat.get(chat.id);
            return (
              <li key={chat.id}>
                <button
                  type="button"
                  className="chat-row"
                  aria-current={chat.id === current ? "true" : undefined}
                  onClick={() => {
                    open(chat.id);
                  }}
                >
                  <span className="chat-row-head">
                    <span className="chat-row-title">
                      {job !== undefined && <Icon name="clock" />}
                      {chat.title}
                    </span>
                    {(unread.has(chat.id) || chat.status === "asking") && (
                      <span className="unread-dot" aria-label="New" />
                    )}
                  </span>
                  <span className="chat-row-meta" data-status={chat.status}>
                    {(chat.status === "running" ||
                      chat.status === "asking") && <WorkingDots />}
                    {chat.thread !== undefined && (
                      <MentionPlace pageId={chat.thread.pageId} />
                    )}
                    {agentName(runtimes, chat.agent)} ·{" "}
                    {runtimes.get(chat.agent.runtimeId)?.onlyHere &&
                      "Only here · "}
                    {job !== undefined && chat.status === "idle"
                      ? jobWords(job)
                      : statusText(
                          chat,
                          waitingFor(runtimes, chat.agent),
                          signInWait(runtimes, chat.agent) !== null,
                          now,
                        )}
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
