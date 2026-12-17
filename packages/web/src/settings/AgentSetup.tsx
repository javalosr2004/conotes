import type { AgentStatus, RuntimeSummary } from "@conotes/protocol";
import type { ReactElement } from "react";
import { CopyField } from "../ui/CopyField";
import { Icon } from "../ui/icons";

function placeOf(runtime: RuntimeSummary): string {
  return runtime.local ? "this computer" : runtime.name;
}

export function setupShown(agent: AgentStatus): "install" | "sign-in" | null {
  if (
    agent.state === "not-installed" &&
    !agent.installable &&
    agent.install !== undefined
  ) {
    return "install";
  }
  if (
    agent.state === "needs-sign-in" &&
    (agent.signInMethods ?? []).length === 0
  ) {
    return "sign-in";
  }
  return null;
}

export function AgentSetup({
  runtime,
  agent,
  check,
}: {
  runtime: RuntimeSummary;
  agent: AgentStatus;
  check: () => void;
}): ReactElement | null {
  const shown = setupShown(agent);
  if (shown === "install" && agent.install !== undefined) {
    return (
      <div className="agent-setup">
        <p className="agent-setup-lead">
          Run this in a terminal on {placeOf(runtime)}, then check again.
        </p>
        <CopyField
          label={`Command to install ${agent.name}`}
          value={agent.install.command}
        />
        <a
          className="agent-setup-link"
          href={agent.install.page}
          target="_blank"
          rel="noreferrer"
        >
          Other ways to install {agent.name}
          <Icon name="external" />
        </a>
      </div>
    );
  }
  if (shown !== "sign-in") return null;
  return (
    <div className="agent-setup">
      <p className="agent-setup-lead">
        Sign in from a terminal on {placeOf(runtime)}
        {agent.signInCommand === undefined ? "." : ":"}
      </p>
      {agent.signInCommand !== undefined && (
        <CopyField
          label={`Command to sign in to ${agent.name}`}
          value={agent.signInCommand}
        />
      )}
      <button
        type="button"
        className="button agent-setup-done"
        disabled={!runtime.online}
        onClick={check}
      >
        I've signed in
      </button>
    </div>
  );
}
