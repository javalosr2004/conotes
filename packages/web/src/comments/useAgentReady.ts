import { agentOptions } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { useWorkspace } from "../workspace/WorkspaceContext";

export function useAgentReady(): boolean | null {
  const guest = useWorkspace().account?.session.kind === "guest";
  const ready = useAgents((state) => agentOptions(state.runtimes).length > 0);
  return guest ? null : ready;
}
