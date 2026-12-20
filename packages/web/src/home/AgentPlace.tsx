import { useState } from "react";
import type { ReactElement } from "react";
import type { JoinedServer } from "@conotes/protocol";
import { FormError, textOf } from "../accounts/AccountCard";
import { useFormSubmit } from "../accounts/useFormSubmit";
import { Modal } from "../ui/Modal";
import { askHome } from "./homeApi";

type Joined = Extract<JoinedServer, { state: "joined" }>;

function AllowRemote({
  server,
  host,
  onAllowed,
  onClose,
}: {
  server: string;
  host: string;
  onAllowed: () => Promise<void>;
  onClose: () => void;
}): ReactElement {
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const answer = await askHome("/api/home/servers/mode", {
      server,
      mode: "remote",
      typed: textOf(form, "typed"),
    });
    if (!answer.ok) return answer.error.message;
    await onAllowed();
    return null;
  });
  const title = `Use your agents from ${host}?`;
  return (
    <Modal label={title} className="is-small" onClose={onClose}>
      <div className="modal-head">
        <h2 className="modal-title">{title}</h2>
      </div>
      <form className="modal-form" onSubmit={onSubmit}>
        <ul className="home-join-terms" aria-label="What remote use means">
          <li>
            You can start agents and answer their questions on the website and
            your phone.
          </li>
          <li>
            Whoever controls that server can do this too. They could have your
            agents read files and run commands on this computer.
          </li>
          <li>
            New chats are kept on the server, unless you pick an agent that
            works only here. Chats already here are not sent.
          </li>
          <li>Agents working now stop.</li>
        </ul>
        <label className="field">
          <span className="field-label">Type {host} to allow this</span>
          <input
            className="field-input"
            name="typed"
            required
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <FormError message={error} />
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button danger" disabled={busy}>
            {busy ? "Switching…" : "Allow remote use"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AgentChoice({
  localOnly,
}: {
  localOnly: boolean;
}): ReactElement {
  return (
    <fieldset className="permission-default">
      <legend className="field-label">Where your agents work</legend>
      <label className="permission-choice">
        <input type="radio" name="mode" value="local" defaultChecked />
        <span>
          <span className="permission-label">Only on this computer</span>
          <span className="permission-detail">
            Use them in this app. The server can&apos;t start them and never
            gets your chats.
          </span>
        </span>
      </label>
      <label className="permission-choice">
        <input type="radio" name="mode" value="remote" disabled={localOnly} />
        <span>
          <span className="permission-label">Also from the server</span>
          <span className="permission-detail">
            Use them on its website and your phone too. Whoever controls the
            server could then start them here.
            {localOnly && " Your company does not allow this."}
          </span>
        </span>
      </label>
    </fieldset>
  );
}

export function RemoteNotice({
  servers,
  onChanged,
}: {
  servers: readonly JoinedServer[];
  onChanged: () => Promise<void>;
}): ReactElement | null {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const undecided = servers.filter(
    (server): server is Joined =>
      server.state === "joined" && server.undecided === true && !server.local,
  );
  const [first] = undecided;
  if (first === undefined) return null;
  const { host } = new URL(first.server);
  const choose = async (mode: "local" | "remote"): Promise<void> => {
    setBusy(true);
    for (const { address } of undecided) {
      const answer = await askHome("/api/home/servers/mode", {
        server: address,
        mode,
        ...(mode === "remote" ? { typed: "" } : {}),
      });
      setError(answer.ok ? null : answer.error.message);
      if (!answer.ok) break;
    }
    await onChanged();
    setBusy(false);
  };
  return (
    <div className="agent-place agent-notice" role="group" aria-label="New">
      <div>
        <span className="permission-label">
          New: your agents can work only on this computer
        </span>
        <span className="permission-detail">
          Now they also work from {host}, so whoever controls it could start
          them here. Keeping them here stops agents working now, turns sharing
          off, and leaves jobs on the website waiting.
        </span>
      </div>
      <div className="agent-notice-buttons">
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void choose("remote")}
        >
          Leave as is
        </button>
        <button
          type="button"
          className="button outlined"
          disabled={busy}
          onClick={() => void choose("local")}
        >
          Keep them here
        </button>
      </div>
      <FormError message={error} />
    </div>
  );
}

export function AgentPlace({
  server,
  onChanged,
}: {
  server: Joined;
  onChanged: () => Promise<void>;
}): ReactElement {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { host } = new URL(server.server);
  const keepHere = async (): Promise<void> => {
    setBusy(true);
    const answer = await askHome("/api/home/servers/mode", {
      server: server.address,
      mode: "local",
    });
    setError(answer.ok ? null : answer.error.message);
    await onChanged();
    setBusy(false);
  };
  return (
    <section className="agent-place" aria-label="Where your agents work">
      <div>
        <span className="permission-label">
          {server.local
            ? "Your agents stay on this computer"
            : `Your agents also work from ${host}`}
        </span>
        <span className="permission-detail">
          {server.local
            ? "Use them in this app. The server gets pages and comments, never your chats, and can't start an agent."
            : "You can start them from the website and your phone, and the server keeps those chats. Keeping them here stops agents working now and turns sharing off. Chats and jobs on the website stay there, and those jobs wait until you allow this again."}
          {server.remoteOff === "server" &&
            ` ${host} does not allow remote use.`}
          {server.remoteOff === "computer" &&
            " Your company does not allow remote use."}
        </span>
      </div>
      {server.remoteOff === undefined && (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => {
            if (server.local) setAsking(true);
            else void keepHere();
          }}
        >
          {server.local
            ? "Allow remote use"
            : busy
              ? "Switching…"
              : "Keep them here"}
        </button>
      )}
      <FormError message={error} />
      {asking && (
        <AllowRemote
          server={server.address}
          host={host}
          onAllowed={async () => {
            setAsking(false);
            await onChanged();
          }}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </section>
  );
}
