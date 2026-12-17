import type {
  AgentChoice,
  AgentStatus,
  RuntimeSummary,
} from "@conotes/protocol";
import type { AgentsState } from "./agentsState";

export interface AgentOption {
  runtime: RuntimeSummary;
  agent: AgentStatus;
}

function runtimeRank(runtime: RuntimeSummary, me: string | null): number {
  const others = me !== null && runtime.owner !== me ? 4 : 0;
  return others + (runtime.online ? 0 : 2) + (runtime.local ? 0 : 1);
}

export function agentOptions(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  me: string | null = null,
): AgentOption[] {
  return [...runtimes.values()]
    .toSorted((a, b) => runtimeRank(a, me) - runtimeRank(b, me))
    .flatMap((runtime) =>
      runtime.agents
        .filter((agent) => agent.state === "ready")
        .map((agent) => ({ runtime, agent })),
    );
}

export function signInOptions(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  me: string | null,
): AgentOption[] {
  return [...runtimes.values()]
    .filter(
      (runtime) => runtime.online && (me === null || runtime.owner === me),
    )
    .flatMap((runtime) =>
      runtime.agents
        .filter((agent) => agent.state === "needs-sign-in")
        .map((agent) => ({ runtime, agent })),
    );
}

export function findAgent(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  choice: AgentChoice,
): AgentOption | null {
  const runtime = runtimes.get(choice.runtimeId);
  const agent = runtime?.agents.find((item) => item.id === choice.agent);
  return runtime === undefined || agent === undefined
    ? null
    : { runtime, agent };
}

export function agentName(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  choice: AgentChoice,
): string {
  return findAgent(runtimes, choice)?.agent.name ?? choice.agent;
}

export function choiceLabel(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  choice: AgentChoice,
): string {
  const found = findAgent(runtimes, choice);
  const name = found?.agent.name ?? choice.agent;
  const model = found?.agent.models.find((item) => item.id === choice.model);
  return model === undefined ? name : `${name} · ${model.name}`;
}

export function isUsable(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  choice: AgentChoice,
): boolean {
  return findAgent(runtimes, choice)?.agent.state === "ready";
}

export function defaultChoice(state: AgentsState): AgentChoice | null {
  const recent = [...state.chats.values()]
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .find((chat) => isUsable(state.runtimes, chat.agent));
  if (recent !== undefined) return recent.agent;
  const first = agentOptions(state.runtimes)[0];
  return first === undefined
    ? null
    : { runtimeId: first.runtime.id, agent: first.agent.id };
}

export function waitingFor(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  choice: AgentChoice,
): string | null {
  const runtime = runtimes.get(choice.runtimeId);
  if (runtime === undefined) return "a computer that is not connected";
  return runtime.online ? null : runtime.name;
}

export function signInWait(
  runtimes: ReadonlyMap<string, RuntimeSummary>,
  choice: AgentChoice,
): string | null {
  const found = findAgent(runtimes, choice);
  if (found?.agent.state !== "needs-sign-in") return null;
  const where = found.runtime.local ? "this computer" : found.runtime.name;
  return `Waiting for you to sign in to ${found.agent.name} on ${where}`;
}
