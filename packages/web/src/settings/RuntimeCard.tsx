import type {
  AgentState,
  AgentStatus,
  PermissionDefault,
  RuntimeChange,
  RuntimeSummary,
} from "@conotes/protocol";
import { useId, useState } from "react";
import type { ReactElement } from "react";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";

const stateLabels: Record<AgentState, string> = {
  ready: "Ready",
  "needs-sign-in": "Needs sign-in",
  off: "Off",
  "not-installed": "Not installed",
  installing: "Installing",
  failed: "Failed",
};

const permissionChoices: {
  value: PermissionDefault;
  label: string;
  detail: string;
}[] = [
  {
    value: "ask",
    label: "Ask every time",
    detail: "Agents ask before running commands or changing files.",
  },
  {
    value: "allow-workspace-changes",
    label: "Allow changes in the workspace",
    detail: "Reading and editing files in this folder needs no answer.",
  },
  {
    value: "allow-all",
    label: "Allow everything",
    detail: "Agents never ask. Use only on a computer set aside for them.",
  },
];

function AgentRow({
  agent,
  online,
  configure,
}: {
  agent: AgentStatus;
  online: boolean;
  configure: (change: RuntimeChange) => void;
}): ReactElement {
  const enabled = agent.state !== "off";
  const canToggle =
    online && agent.state !== "not-installed" && agent.state !== "installing";
  return (
    <li className="agent-row" data-state={agent.state}>
      <div className="agent-text">
        <span className="agent-name">{agent.name}</span>
        <span className="agent-state">
          {agent.state === "installing" && <WorkingDots />}
          {stateLabels[agent.state]}
        </span>
        {agent.message !== undefined && (
          <span className="agent-message">{agent.message}</span>
        )}
      </div>
      {agent.state === "not-installed" && agent.installable && (
        <button
          type="button"
          className="button"
          disabled={!online}
          onClick={() => {
            configure({ kind: "agent.install", agent: agent.id });
          }}
        >
          Install
        </button>
      )}
      {agent.custom && (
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
          checked={enabled && agent.state !== "not-installed"}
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
    </li>
  );
}

function agentIdOf(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "agent"
  );
}

function AddAgent({
  online,
  configure,
}: {
  online: boolean;
  configure: (change: RuntimeChange) => void;
}): ReactElement {
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const words = command.trim().split(/\s+/).filter(Boolean);
  return (
    <details className="add-agent">
      <summary>Add your own agent</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() === "" || words.length === 0) return;
          configure({
            kind: "agent.add",
            agent: agentIdOf(name),
            name: name.trim(),
            command: words,
          });
          setName("");
          setCommand("");
        }}
      >
        <label>
          Name
          <input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </label>
        <label>
          Command that speaks ACP
          <input
            value={command}
            placeholder="my-agent --acp"
            spellCheck={false}
            onChange={(event) => {
              setCommand(event.target.value);
            }}
          />
        </label>
        <button
          type="submit"
          className="button"
          disabled={!online || name.trim() === "" || words.length === 0}
        >
          Add agent
        </button>
      </form>
    </details>
  );
}

function RemoveComputer({
  name,
  onRemove,
}: {
  name: string;
  onRemove: () => void;
}): ReactElement {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        className="button runtime-remove"
        onClick={() => {
          setAsking(true);
        }}
      >
        Remove
      </button>
    );
  }
  return (
    <div className="runtime-confirm" role="group" aria-label={`Remove ${name}`}>
      <p>
        It disconnects now and needs <code>conotes connect</code> to come back.
        Its folder stays on that computer.
      </p>
      <div className="runtime-confirm-actions">
        <button
          type="button"
          className="button"
          onClick={() => {
            setAsking(false);
          }}
        >
          Keep it
        </button>
        <button type="button" className="button danger" onClick={onRemove}>
          Remove {name}
        </button>
      </div>
    </div>
  );
}

export function RuntimeCard({
  runtime,
}: {
  runtime: RuntimeSummary;
}): ReactElement {
  const { agents } = useWorkspace();
  const groupId = useId();
  const configure = (change: RuntimeChange): void => {
    agents.configure(runtime.id, change);
  };
  return (
    <section className="runtime" aria-label={runtime.name}>
      <header className="runtime-head">
        <span
          className="runtime-dot"
          data-online={runtime.online}
          aria-hidden="true"
        />
        <div className="runtime-text">
          <h3 className="runtime-name">
            {runtime.name}
            {runtime.local && (
              <span className="runtime-tag">This computer</span>
            )}
          </h3>
          <p className="runtime-meta">
            <span>
              {runtime.online ? "Online" : "Offline"}
              {runtime.working > 0 &&
                ` · working on ${runtime.working} ${runtime.working === 1 ? "chat" : "chats"}`}
              {" ·"}
            </span>
            {!runtime.local && <span>mirrors this workspace in</span>}
            <span className="runtime-folder" title={runtime.folder}>
              <bdi>{runtime.folder}</bdi>
            </span>
          </p>
        </div>
        {!runtime.local && (
          <RemoveComputer
            name={runtime.name}
            onRemove={() => {
              agents.forget(runtime.id);
            }}
          />
        )}
      </header>
      <h4 className="runtime-label">Agents</h4>
      <ul className="agent-list">
        {runtime.agents.map((agent) => (
          <AgentRow
            key={agent.id}
            agent={agent}
            online={runtime.online}
            configure={configure}
          />
        ))}
      </ul>
      <AddAgent online={runtime.online} configure={configure} />
      <fieldset className="permission-default" disabled={!runtime.online}>
        <legend className="runtime-label">Permissions</legend>
        {permissionChoices.map((choice) => (
          <label key={choice.value} className="permission-choice">
            <input
              type="radio"
              name={groupId}
              value={choice.value}
              checked={runtime.permissionDefault === choice.value}
              onChange={() => {
                configure({
                  kind: "permissions",
                  permissionDefault: choice.value,
                });
              }}
            />
            <span>
              <span className="permission-label">{choice.label}</span>
              <span className="permission-detail">{choice.detail}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}
