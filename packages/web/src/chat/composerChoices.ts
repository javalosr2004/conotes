import type {
  AgentChoice,
  AgentSlashCommand,
  RuntimeSummary,
  TreeEntry,
} from "@conotes/protocol";
import { agentOptions } from "../agents/agentChoice";
import type { PickItem } from "../menus/PickList";

export type ComposerChoice = PickItem &
  (
    | { kind: "command" }
    | { kind: "page"; pageId: string }
    | { kind: "agent"; choice: AgentChoice }
  );

const shown = 8;

function matches(query: string, ...texts: string[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = texts.join(" ").toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export function commandChoices(
  commands: readonly AgentSlashCommand[],
  query: string,
): ComposerChoice[] {
  return commands
    .filter((command) =>
      command.name.toLowerCase().startsWith(query.toLowerCase()),
    )
    .map((command) => ({
      id: `command/${command.name}`,
      kind: "command" as const,
      label: `/${command.name}`,
      ...(command.description === "" ? {} : { detail: command.description }),
    }));
}

export function contextChoices(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  entries: Iterable<TreeEntry>,
  me: string | null,
  query: string,
): ComposerChoice[] {
  const agents = new Map<string, ComposerChoice>();
  for (const { runtime, agent } of agentOptions(runtimes, me)) {
    if (agents.has(agent.id) || !matches(query, agent.name)) continue;
    agents.set(agent.id, {
      id: `agent/${agent.id}`,
      kind: "agent",
      label: agent.name,
      detail: "Agent · hand this message to it",
      icon: "artifact",
      choice: { runtimeId: runtime.id, agent: agent.id },
    });
  }
  const pages: ComposerChoice[] = [];
  for (const entry of entries) {
    if (entry.kind !== "page" || entry.id === null) continue;
    if (!matches(query, entry.title)) continue;
    pages.push({
      id: `page/${entry.id}`,
      kind: "page",
      label: entry.title,
      detail: "Page · add as context",
      icon: "page",
      pageId: entry.id,
    });
  }
  return [...agents.values(), ...pages].slice(0, shown);
}
