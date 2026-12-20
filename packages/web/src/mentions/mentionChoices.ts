import type { MentionTarget } from "@conotes/core";
import type { ChatSummary, Person, RuntimeSummary } from "@conotes/protocol";
import { useCallback, useMemo } from "react";
import { agentName, agentOptions } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { useInbox } from "../inbox/inboxState";
import type { PickItem } from "../menus/PickList";
import { useStore } from "../state/store";
import { useWorkspace } from "../workspace/WorkspaceContext";

export interface MentionChoice extends PickItem {
  target: MentionTarget;
  chat?: { id: string; agentName: string };
}

const shown = 8;

function named(query: string): (choice: MentionChoice) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (choice) =>
    words.every((word) => choice.label.toLowerCase().includes(word));
}

function agentChoices(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
): MentionChoice[] {
  const agents = new Map(
    agentOptions(runtimes).map(({ agent }) => [agent.id, agent.name]),
  );
  return [...agents].map(([id, name]) => ({
    id: `agent/${id}`,
    label: name,
    detail: "Agent · starts working",
    icon: "artifact",
    target: { kind: "agent", id },
  }));
}

export function currentChatChoice(
  chat: ChatSummary,
  runtimes: ReadonlyMap<string, RuntimeSummary>,
): MentionChoice {
  const name = agentName(runtimes, chat.agent);
  return {
    id: `chat/${chat.id}`,
    label: "Current chat",
    detail: `${name} · continues ${chat.title}`,
    icon: "chat",
    target: { kind: "agent", id: chat.agent.agent },
    chat: { id: chat.id, agentName: name },
  };
}

export function mentionChoices(
  people: readonly Person[],
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  query: string,
): MentionChoice[] {
  const all: MentionChoice[] = [
    ...agentChoices(runtimes),
    ...people.map((person) => ({
      id: `person/${person.userId}`,
      label: person.name,
      detail: "Person · gets notified",
      icon: "people" as const,
      target: { kind: "person" as const, id: person.userId },
    })),
  ];
  return all.filter(named(query)).slice(0, shown);
}

export function useMentionChoices(): (query: string) => MentionChoice[] {
  const people = useInbox((inbox) => inbox.people);
  const runtimes = useAgents((agents) => agents.runtimes);
  return useCallback(
    (query: string) => mentionChoices(people, runtimes, query),
    [people, runtimes],
  );
}

export function useCommentMentions(): {
  agents: readonly MentionChoice[];
  choices: (query: string) => MentionChoice[];
} {
  const workspace = useWorkspace();
  const guest = workspace.account?.session.kind === "guest";
  const chatId = useStore(workspace.side, (panel) => panel.chatId);
  const runtimes = useAgents((state) => state.runtimes);
  const chat = useAgents((state) =>
    chatId === null ? undefined : state.chats.get(chatId),
  );
  const others = useMentionChoices();
  return useMemo(() => {
    const current =
      chat === undefined ? [] : [currentChatChoice(chat, runtimes)];
    return {
      agents: guest ? [] : [...current, ...agentChoices(runtimes)],
      choices: (query) => [...current.filter(named(query)), ...others(query)],
    };
  }, [guest, chat, runtimes, others]);
}
