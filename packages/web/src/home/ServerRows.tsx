import { useRef, useState } from "react";
import type { ReactElement } from "react";
import { serverOriginOf } from "@conotes/protocol";
import type { JoinedServer } from "@conotes/protocol";
import { FormError, textOf } from "../accounts/AccountCard";
import { useFormSubmit } from "../accounts/useFormSubmit";
import { MenuButton } from "../menus/MenuButton";
import { Icon } from "../ui/icons";
import { AgentChoice } from "./AgentPlace";
import { askHome } from "./homeApi";
import { ServerSettings } from "./ServerSettings";

function hostOf(server: string): string {
  return new URL(server).host;
}

type Joined = Extract<JoinedServer, { state: "joined" }>;

export function openLink(server: Joined): string {
  return server.here ? `/w/${server.workspaceId}` : teamLink(server);
}

function teamLink({ server, workspaceId, runtimeId }: Joined): string {
  const hint = new URLSearchParams({
    computer: runtimeId,
    picker: window.location.origin,
  });
  return `${server}/w/${workspaceId}#${hint.toString()}`;
}

export function ServerRow({
  server,
  alone,
  settingsFirst,
  onChanged,
}: {
  server: JoinedServer;
  alone: boolean;
  settingsFirst: boolean;
  onChanged: () => Promise<void>;
}): ReactElement {
  const [settingsOpen, setSettingsOpen] = useState(
    settingsFirst && server.state === "joined" && !server.local,
  );
  const host = hostOf(server.server);
  const leave = (): void => {
    void askHome("/api/home/servers/leave", { server: server.address }).then(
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
        href={openLink(server)}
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
          {server.local && " · Agents stay here"}
          {server.outdated &&
            " · Update this server to use its workspaces in this app"}
        </span>
      </a>
      <MenuButton
        label={`More for ${server.workspaceName}`}
        menuLabel={host}
        className="button icon home-row-more"
        items={[
          {
            id: "website",
            label: "Open on the website",
            icon: "external",
            onSelect: () => {
              window.open(teamLink(server), "_blank", "noreferrer");
            },
          },
          {
            id: "settings",
            label: "What it may do on this computer",
            icon: "computer",
            onSelect: () => {
              setSettingsOpen(true);
            },
          },
          {
            id: "more",
            label: "Connect more workspaces",
            icon: "plus",
            onSelect: () => {
              void askHome("/api/home/servers", {
                server: server.server,
                mode: server.local ? "local" : "remote",
              }).then(onChanged);
            },
          },
          {
            id: "leave",
            label: alone ? "Leave this server" : "Leave this workspace",
            icon: "signOut",
            danger: true,
            onSelect: leave,
          },
        ]}
      >
        <Icon name="more" />
      </MenuButton>
      {settingsOpen && (
        <ServerSettings
          server={server}
          onChanged={onChanged}
          onClose={() => {
            setSettingsOpen(false);
            window.history.replaceState(null, "", window.location.pathname);
          }}
        />
      )}
    </li>
  );
}

export function JoinServer({
  localOnly,
  onJoined,
  onCancel,
}: {
  localOnly: boolean;
  onJoined: () => void;
  onCancel: () => void;
}): ReactElement {
  const field = useRef<HTMLInputElement>(null);
  const [accepting, setAccepting] = useState(false);
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const typed = textOf(form, "server");
    const server = serverOriginOf(typed);
    if (server === null) return `${typed.trim()} is not a server address`;
    const invitation = /\/invite(#.+)$/.exec(typed.trim())?.[1];
    if (invitation !== undefined) {
      window.open(`${server}/invite${invitation}`, "_blank", "noopener");
      if (field.current !== null) field.current.value = server;
      setAccepting(true);
      return null;
    }
    const answer = await askHome("/api/home/servers", {
      server,
      mode: textOf(form, "mode"),
    });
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
          ref={field}
          className="field-input"
          name="server"
          required
          autoFocus
          autoComplete="url"
          inputMode="url"
          placeholder="https://notes.example.com"
        />
      </label>
      <AgentChoice localOnly={localOnly} />
      <ul className="home-join-terms" aria-label="What joining means">
        <li>
          The workspaces you pick are copied to folders in ~/CoNotes and kept in
          sync.
        </li>
        <li>Your agents run here, with your sign-ins.</li>
        <li>
          The server sees nothing else here. Only you decide, on this computer,
          who may use it and what agents may do.
        </li>
        <li>Leave any time from this list.</li>
      </ul>
      {accepting && (
        <p role="status">
          That link is an invitation. Accept it in the tab that opened, then
          press Join.
        </p>
      )}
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
