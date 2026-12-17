import type {
  AgentState,
  AgentStatus,
  RuntimeChange,
  RuntimeSummary,
} from "@conotes/protocol";
import { useState } from "react";
import type { ReactElement } from "react";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { AgentSetup, setupShown } from "./AgentSetup";
import { AgentSignIn } from "./AgentSignIn";

const stateLabels: Record<AgentState, string> = {
  ready: "Ready",
  "needs-sign-in": "Needs sign-in",
  off: "Off",
  "not-installed": "Not installed",
  installing: "Installing",
  failed: "Failed",
};

export function AgentRow({
  runtime,
  agent,
  configure,
  signingIn: opened,
}: {
  runtime: RuntimeSummary;
  agent: AgentStatus;
  configure: (change: RuntimeChange) => void;
  signingIn: boolean;
}): ReactElement {
  const { agents } = useWorkspace();
  const [signingIn, setSigningIn] = useState(opened);
  const online = runtime.online;
  const enabled = agent.state !== "off";
  const missing = agent.state === "not-installed" || agent.state === "failed";
  const canToggle = online && !missing && agent.state !== "installing";
  const setup = setupShown(agent);
  const methods = agent.signInMethods ?? [];
  const step = agent.signIn?.step.kind;
  const showSignIn =
    online && (signingIn || (step !== undefined && step !== "done"));
  const offerSignIn =
    agent.state === "needs-sign-in" && methods.length > 0 && !showSignIn;
  const signedIn = agent.state === "ready" && step === "done";
  return (
    <li className="agent-row" data-state={agent.state}>
      <div className="agent-line">
        <div className="agent-text">
          <span className="agent-name">{agent.name}</span>
          <span className="agent-state">
            {agent.state === "installing" && <WorkingDots />}
            {signedIn ? "Signed in" : stateLabels[agent.state]}
          </span>
          {agent.message !== undefined && setup === null && (
            <span className="agent-message">{agent.message}</span>
          )}
        </div>
        {offerSignIn && (
          <button
            type="button"
            className="button sign-in-start"
            disabled={!online}
            onClick={() => {
              const [only] = methods;
              if (methods.length === 1 && only !== undefined) {
                agents.signIn(runtime.id, agent.id, only.id);
              }
              setSigningIn(true);
            }}
          >
            Sign in
          </button>
        )}
        {(agent.state === "not-installed" || agent.state === "failed") &&
          agent.installable && (
            <button
              type="button"
              className="button"
              disabled={!online}
              onClick={() => {
                configure({ kind: "agent.install", agent: agent.id });
              }}
            >
              {agent.state === "failed" ? "Try again" : "Install"}
            </button>
          )}
        {agent.custom && runtime.local && (
          <button
            type="button"
            className="button"
            disabled={!online}
            onClick={() => {
              configure({ kind: "agent.remove", agent: agent.id });
            }}
          >
            Remove
          </button>
        )}
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={enabled && !missing}
            disabled={!canToggle}
            aria-label={`Use ${agent.name}`}
            onChange={(event) => {
              configure({
                kind: "agent.enable",
                agent: agent.id,
                enabled: event.target.checked,
              });
            }}
          />
          <span aria-hidden="true" />
        </label>
      </div>
      <AgentSetup
        runtime={runtime}
        agent={agent}
        check={() => {
          configure({ kind: "agents.check" });
        }}
      />
      {showSignIn && (
        <AgentSignIn
          runtime={runtime}
          agent={agent}
          onClose={() => {
            setSigningIn(false);
          }}
        />
      )}
    </li>
  );
}
