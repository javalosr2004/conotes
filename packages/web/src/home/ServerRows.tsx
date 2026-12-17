import type { ReactElement } from "react";
import type { JoinedServer } from "@conotes/protocol";
import { FormError, textOf } from "../accounts/AccountCard";
import { useFormSubmit } from "../accounts/useFormSubmit";
import { MenuButton } from "../menus/MenuButton";
import { Icon } from "../ui/icons";
import { askHome } from "./homeApi";

function hostOf(server: string): string {
  return new URL(server).host;
}

export function ServerRow({
  server,
  onChanged,
}: {
  server: JoinedServer;
  onChanged: () => Promise<void>;
}): ReactElement {
  const host = hostOf(server.server);
  const leave = (): void => {
    void askHome("/api/home/servers/leave", { server: server.server }).then(
      onChanged,
    );
  };
  if (server.state === "approving") {
    return (
      <li className="home-row approving">
        <div className="home-row-main">
          <span className="home-row-name">Waiting for approval on {host}</span>
          <span className="home-row-detail">
            Approve this computer on the page that opened. It shows this code:
          </span>
          <span className="home-code">{server.code}</span>
        </div>
        <div className="home-row-buttons">
          <a
            className="button"
            href={server.link}
            target="_blank"
            rel="noreferrer"
          >
            Approve
            <Icon name="external" />
          </a>
          <button type="button" className="button" onClick={leave}>
            Cancel
          </button>
        </div>
      </li>
    );
  }
  if (server.state === "failed") {
    return (
      <li className="home-row missing">
        <div className="home-row-main">
          <span className="home-row-name">{host}</span>
          <span className="home-row-detail">{server.message}</span>
        </div>
        <button
          type="button"
          className="button"
          aria-label={`Remove ${host}`}
          onClick={leave}
        >
          Remove
        </button>
      </li>
    );
  }
  return (
    <li className="home-row">
      <a
        className="home-row-main home-row-open"
        href={`${server.server}/w/${server.workspaceId}#${new URLSearchParams({ computer: server.runtimeId, picker: window.location.origin }).toString()}`}
        target="_blank"
        rel="noreferrer"
      >
        <span className="home-row-name">
          {server.workspaceName}
          <Icon name="external" />
        </span>
        <span className="home-row-detail">
          <span
            className={`home-dot${server.online ? " online" : ""}`}
            aria-hidden="true"
          />
          {server.online ? "Connected" : "Not reachable"} · {host}
        </span>
      </a>
      <MenuButton
        label={`More for ${host}`}
        menuLabel={host}
        className="button icon home-row-more"
        items={[
          {
            id: "leave",
            label: "Leave this server",
            icon: "signOut",
            danger: true,
            onSelect: leave,
          },
        ]}
      >
        <Icon name="more" />
      </MenuButton>
    </li>
  );
}

export function JoinServer({
  onJoined,
  onCancel,
}: {
  onJoined: () => void;
  onCancel: () => void;
}): ReactElement {
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const typed = textOf(form, "server").trim();
    const server = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
    const answer = await askHome("/api/home/servers", { server });
    if (!answer.ok) return answer.error.message;
    onJoined();
    return null;
  });
  return (
    <form
      className="home-create"
      aria-label="Join a team server"
      onSubmit={onSubmit}
    >
      <label className="field">
        <span className="field-label">Team server link</span>
        <input
          className="field-input"
          name="server"
          required
          autoFocus
          autoComplete="url"
          inputMode="url"
          placeholder="https://notes.example.com"
        />
        <span className="field-hint">
          This computer then works for you there: it keeps a copy of the
          workspace and runs your agents.
        </span>
      </label>
      <FormError message={error} />
      <div className="home-create-actions">
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? "Starting…" : "Join"}
        </button>
      </div>
    </form>
  );
}
