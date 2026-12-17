import type { AgentOption } from "../agents/agentChoice";
import { openDialog } from "../workspace/actions";
import type { Workspace } from "../workspace/workspace";

export function openSignIn(
  workspace: Workspace,
  { runtime, agent }: AgentOption,
): void {
  const [only, ...others] = agent.signInMethods ?? [];
  if (only !== undefined && others.length === 0 && runtime.online) {
    workspace.agents.signIn(runtime.id, agent.id, only.id);
  }
  openDialog(workspace, {
    kind: "computers",
    signIn: { runtimeId: runtime.id, agent: agent.id },
  });
}
