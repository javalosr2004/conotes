import type {
  AgentStatus,
  RuntimeChange,
  RuntimeSummary,
} from "@conotes/protocol";
import { useId, useState } from "react";
import type { ReactElement } from "react";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { AgentHandoffs } from "./AgentHandoffs";
import { AgentRow } from "./AgentRow";
import { ComputerRules } from "./ComputerRules";
import { permissionChoices } from "./permissionChoices";

function isFeatured(agent: AgentStatus): boolean {
  return (
    agent.install !== undefined ||
    agent.custom ||
    agent.state !== "not-installed"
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
            className="field-input is-small"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </label>
        <label>
          Command that speaks ACP
          <input
            className="field-input is-small"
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
          className="button outlined"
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
  signingIn,
}: {
  runtime: RuntimeSummary;
  signingIn: string | null;
}): ReactElement {
  const { agents } = useWorkspace();
  const [checkedAt, setCheckedAt] = useState<RuntimeSummary | null>(null);
  const configure = (change: RuntimeChange): void => {
    agents.configure(runtime.id, change);
  };
  const featured = runtime.agents.filter(isFeatured);
  const others = runtime.agents.filter((agent) => !isFeatured(agent));
  const otherNames = others.map((agent) => agent.name).join(", ");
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
      <div className="agents-head">
        <h4 className="runtime-label">Agents</h4>
        <button
          type="button"
          className="button agents-check"
          disabled={!runtime.online}
          onClick={() => {
            setCheckedAt(runtime);
            configure({ kind: "agents.check" });
          }}
        >
          {checkedAt === runtime ? "Checking…" : "Check again"}
        </button>
      </div>
      <ul className="agent-list">
        {featured.map((agent) => (
          <AgentRow
            key={agent.id}
            runtime={runtime}
            agent={agent}
            configure={configure}
            signingIn={signingIn === agent.id}
          />
        ))}
      </ul>
      {others.length > 0 && (
        <details className="more-agents">
          <summary>
            Other agents <span className="more-agents-names">{otherNames}</span>
          </summary>
          <ul className="agent-list">
            {others.map((agent) => (
              <AgentRow
                key={agent.id}
                runtime={runtime}
                agent={agent}
                configure={configure}
                signingIn={signingIn === agent.id}
              />
            ))}
          </ul>
        </details>
      )}
      {!runtime.local && <ComputerRules runtime={runtime} />}
      {runtime.local && (
        <AddAgent online={runtime.online} configure={configure} />
      )}
      {runtime.local && (
        <PermissionDefault runtime={runtime} configure={configure} />
      )}
      {runtime.local && (
        <AgentHandoffs
          value={runtime.agentHandoffs}
          disabled={!runtime.online}
          onSave={(agentHandoffs) => {
            configure({ kind: "handoffs", agentHandoffs });
          }}
        />
      )}
    </section>
  );
}

function PermissionDefault({
  runtime,
  configure,
}: {
  runtime: RuntimeSummary;
  configure: (change: RuntimeChange) => void;
}): ReactElement {
  const groupId = useId();
  return (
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
  );
}
