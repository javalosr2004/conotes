import type { ReactElement } from "react";
import { agentOptions, signInOptions } from "../agents/agentChoice";
import { useAgents } from "../agents/useAgents";
import { openSignIn } from "../settings/openSignIn";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { signedInUser } from "../workspace/workspaceUser";

function useNoAgent(): {
  title: string;
  action: string;
  act: () => void;
} | null {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const me = signedInUser(workspace);
  if (agentOptions(runtimes, me).length > 0) return null;
  const computers = () => {
    openDialog(workspace, { kind: "computers" });
  };
  const [signIn] = signInOptions(runtimes, me);
  if (signIn !== undefined) {
    return {
      title: `Sign in to ${signIn.agent.name} to start`,
      action: "Sign in",
      act: () => {
        openSignIn(workspace, signIn);
      },
    };
  }
  const mine = [...runtimes.values()].filter(
    (runtime) => me === null || runtime.owner === me,
  );
  const here = mine.find((runtime) => runtime.local) ?? mine[0];
  if (here === undefined) {
    return {
      title: "No computer connected yet",
      action: "Connect one",
      act: computers,
    };
  }
  return {
    title: `No agent on ${here.local ? "this computer" : here.name} yet`,
    action: "Set one up",
    act: computers,
  };
}

export function NoAgent({
  children,
}: {
  children: ReactElement;
}): ReactElement {
  const missing = useNoAgent();
  if (missing === null) return children;
  return (
    <div className="chat-empty">
      <p className="chat-empty-title">{missing.title}</p>
      <div>
        <button
          type="button"
          className="button primary chat-empty-action"
          onClick={missing.act}
        >
          {missing.action}
        </button>
      </div>
    </div>
  );
}
