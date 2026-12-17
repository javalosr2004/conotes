import type { MentionTarget } from "@conotes/core";
import type { Person, RuntimeSummary } from "@conotes/protocol";
import { useCallback } from "react";
import { agentOptions } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { useInbox } from "../inbox/inboxState";
import type { PickItem } from "../menus/PickList";

export interface MentionChoice extends PickItem {
  target: MentionTarget;
}

const shown = 8;

export function mentionChoices(
  people: readonly Person[],
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  query: string,
): MentionChoice[] {
  const agents = new Map(
    agentOptions(runtimes).map(({ agent }) => [agent.id, agent.name]),
  );
  const all: MentionChoice[] = [
    ...[...agents].map(([id, name]) => ({
      id: `agent/${id}`,
      label: name,
      detail: "Agent · starts working",
      icon: "artifact" as const,
      target: { kind: "agent" as const, id },
    })),
    ...people.map((person) => ({
      id: `person/${person.userId}`,
      label: person.name,
      detail: "Person · gets notified",
      icon: "people" as const,
      target: { kind: "person" as const, id: person.userId },
    })),
  ];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return all
    .filter((choice) =>
      words.every((word) => choice.label.toLowerCase().includes(word)),
    )
    .slice(0, shown);
}

export function useMentionChoices(): (query: string) => MentionChoice[] {
  const people = useInbox((inbox) => inbox.people);
  const runtimes = useAgents((agents) => agents.runtimes);
  return useCallback(
    (query: string) => mentionChoices(people, runtimes, query),
    [people, runtimes],
  );
}
