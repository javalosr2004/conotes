import type {
  PermissionDefault,
  RuntimeChange,
  RuntimeSummary,
} from "@conotes/protocol";
import { useId, useState } from "react";
import type { ReactElement } from "react";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { AgentRow } from "./AgentRow";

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
  shareable,
}: {
  runtime: RuntimeSummary;
  shareable: boolean;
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
      {shareable && (
        <label className="runtime-share">
          <span>
            <span className="permission-label">Share with this workspace</span>
            <span className="permission-detail">
              Members can run agents and jobs here. Their agents can read and
              change only what they can open in this workspace, and can&apos;t
              run commands on this computer. Settings and sign-in stay yours.
            </span>
          </span>
          <span className="switch">
            <input
              type="checkbox"
              role="switch"
              checked={runtime.shared}
              aria-label={`Share ${runtime.name}`}
              onChange={(event) => {
                agents.share(runtime.id, event.target.checked);
              }}
            />
            <span aria-hidden="true" />
          </span>
        </label>
      )}
      <h4 className="runtime-label">Agents</h4>
      <ul className="agent-list">
        {runtime.agents.map((agent) => (
          <AgentRow
            key={agent.id}
            runtime={runtime}
            agent={agent}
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
