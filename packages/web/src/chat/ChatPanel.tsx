import "./chat.css";
import "./turn.css";
import type { AgentChoice } from "@conotes/protocol";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { defaultChoice, findAgent } from "../agents/agentChoice";
import { rememberPicks, withLastPicks } from "../agents/agentPicks";
import { useAgents } from "../agents/useAgents";
import { JobBar } from "../jobs/JobBar";
import { JobForm } from "../jobs/JobForm";
import { JobList } from "../jobs/JobList";
import { jobOfChat } from "../jobs/jobs";
import { useJobs } from "../jobs/useJobs";
import { MenuButton } from "../menus/MenuButton";
import { showChat } from "../side/panelState";
import { useSide } from "../side/useSide";
import { RenameField } from "../sidebar/RenameField";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { ChatList } from "./ChatList";
import { Composer } from "./Composer";
import { Conversation } from "./Conversation";

function DeleteChat({
  title,
  job,
  onDelete,
  onClose,
}: {
  title: string;
  job: boolean;
  onDelete: () => void;
  onClose: () => void;
}): ReactElement {
  return (
    <Modal label="Delete chat" className="confirm" onClose={onClose}>
      <div className="modal-head">
        <h2 className="modal-title">Delete “{title}”?</h2>
      </div>
      <p className="confirm-text">
        {job
          ? "The job stops, and its chat and run history are removed. "
          : "The chat and its history are removed. "}
        Changes the agent made to pages stay.
      </p>
      <div className="confirm-actions">
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button danger" onClick={onDelete}>
          Delete
        </button>
      </div>
    </Modal>
  );
}

function ChatView(): ReactElement {
  const workspace = useWorkspace();
  const { agents, side } = workspace;
  const chatId = useSide((panel) => panel.chatId);
  const draftAgent = useSide((panel) => panel.draftAgent);
  const focus = useSide((panel) => panel.focus);
  const state = useAgents((all) => all);
  const job = useJobs((jobs) => jobOfChat(jobs, chatId));
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const summary = chatId === null ? undefined : state.chats.get(chatId);
  const chat = chatId === null ? undefined : state.open.get(chatId);
  const title = summary?.title ?? (chatId === null ? "New chat" : "Chat");

  useEffect(() => {
    if (chatId !== null) agents.open(chatId);
  }, [agents, chatId]);

  const lastPicks = (picked: AgentChoice): AgentChoice =>
    withLastPicks(picked, findAgent(state.runtimes, picked)?.agent);
  const fallback = defaultChoice(state);
  const choice: AgentChoice | null =
    chatId === null
      ? (draftAgent ?? (fallback === null ? null : lastPicks(fallback)))
      : (summary?.agent ?? chat?.agent ?? null);
  const choose = (picked: AgentChoice): void => {
    const agent = lastPicks(picked);
    rememberPicks(agent);
    if (chatId === null) {
      side.update((panel) => ({ ...panel, draftAgent: agent }));
    } else {
      agents.setAgent(chatId, agent);
    }
  };
  const running = chat?.turns.findLast((turn) => turn.status === "running");

  return (
    <div className="chat-view">
      <div className="chat-head">
        <button
          type="button"
          className="button icon"
          aria-label="All chats"
          title="All chats"
          onClick={() => {
            side.update((panel) => ({ ...panel, listing: true }));
          }}
        >
          <Icon name="list" />
        </button>
        {renaming && chatId !== null ? (
          <RenameField
            label="Chat title"
            title={title}
            onDone={(next) => {
              setRenaming(false);
              const trimmed = next?.trim() ?? "";
              if (trimmed !== "" && trimmed !== title) {
                agents.rename(chatId, trimmed);
              }
            }}
          />
        ) : (
          <h2 className="chat-title">{title}</h2>
        )}
        <button
          type="button"
          className="button icon"
          aria-label="New chat"
          title="New chat"
          onClick={() => {
            side.update((panel) => showChat(panel, null));
          }}
        >
          <Icon name="plus" />
        </button>
        {chatId !== null && (
          <MenuButton
            label="Chat actions"
            className="button icon"
            placement="bottom-end"
            items={[
              {
                id: "rename",
                label: "Rename",
                icon: "edit",
                onSelect: () => {
                  setRenaming(true);
                },
              },
              {
                id: "delete",
                label: "Delete",
                icon: "trash",
                danger: true,
                onSelect: () => {
                  setDeleting(true);
                },
              },
            ]}
          >
            <Icon name="more" />
          </MenuButton>
        )}
      </div>
      {job !== null && <JobBar job={job} />}
      <Conversation chatId={chatId} chat={chat} agent={choice} />
      <Composer
        key={chatId ?? "new"}
        chatId={chatId}
        choice={choice}
        onChoose={choose}
        onStop={
          running === undefined || chatId === null
            ? null
            : () => {
                agents.cancel(chatId, running.turnId);
              }
        }
        focusKey={focus}
      />
      {deleting && chatId !== null && (
        <DeleteChat
          title={title}
          job={job !== null}
          onClose={() => {
            setDeleting(false);
          }}
          onDelete={() => {
            setDeleting(false);
            agents.remove(chatId);
            side.update((panel) => showChat(panel, null));
          }}
        />
      )}
    </div>
  );
}

export function ChatPanel(): ReactElement {
  const listing = useSide((panel) => panel.listing);
  const jobForm = useSide((panel) => panel.jobForm);
  const tab = useSide((panel) => panel.tab);
  if (jobForm !== null) return <JobForm jobId={jobForm.jobId} />;
  if (tab === "jobs") return <JobList />;
  return listing ? <ChatList /> : <ChatView />;
}
