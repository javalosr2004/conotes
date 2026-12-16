import { useStore } from "../state/store";
import { useWorkspace } from "../workspace/WorkspaceContext";
import type { AgentsState } from "./agentsState";

export function useAgents<Selected>(
  select: (state: AgentsState) => Selected,
): Selected {
  return useStore(useWorkspace().agents.state, select);
}
