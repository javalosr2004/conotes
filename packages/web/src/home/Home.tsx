import "./home.css";
import "../ui/button.css";
import "../ui/field.css";
import { useCallback, useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { HomeView, LaunchCommand } from "@conotes/protocol";
import { LocalLocked } from "../accounts/LocalLocked";
import { forgetLocalKey, localKey, lockedReason } from "../accounts/localKey";
import { Logo } from "../brand/Logo";
import { Starting } from "../app/Starting";
import { CreateWorkspace } from "./CreateWorkspace";
import { FolderBrowser } from "./FolderBrowser";
import { JoinServer, ServerRow } from "./ServerRows";
import { WorkspaceRow } from "./WorkspaceRow";
import { listFolders, readHome, workspaceFrom } from "./homeApi";

type Loaded =
  | { kind: "loading" }
  | { kind: "locked"; message: string }
  | { kind: "ready"; view: HomeView };

export type HomeOpen = "none" | "create" | "browse" | "join";

const homeOpens: readonly HomeOpen[] = ["create", "browse", "join"];

export function homePath(open: HomeOpen): string {
  return open === "none" ? "/" : `/?open=${open}`;
}

function openInUrl(): HomeOpen {
  const asked = new URLSearchParams(window.location.search).get("open");
  return homeOpens.find((open) => open === asked) ?? "none";
}

export function Home({
  command,
  onOpen,
}: {
  command: LaunchCommand;
  onOpen: (workspaceId: string) => void;
}): ReactElement {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [open, setOpen] = useState<HomeOpen>(openInUrl);
  const [renamed, setRenamed] = useState<{ id: string; from: string } | null>(
    null,
  );
  const [settingsFor] = useState(() =>
    new URLSearchParams(window.location.search).get("server"),
  );

  const [held] = useState(() => localKey() !== null);
  const refresh = useCallback(
    () =>
      readHome().then((answer) => {
        if (!answer.ok && answer.error.code === "signed-out") forgetLocalKey();
        setLoaded(
          answer.ok
            ? { kind: "ready", view: answer.value }
            : { kind: "locked", message: answer.error.message },
        );
      }),
    [],
  );

  const view = loaded.kind === "ready" ? loaded.view : null;
  const approving =
    view?.servers.some((server) => server.state === "approving") ?? false;

  useEffect(() => {
    if (!held) return;
    void refresh();
    const timer = window.setInterval(
      () => void refresh(),
      approving ? 1500 : 5000,
    );
    return () => {
      window.clearInterval(timer);
    };
  }, [held, refresh, approving]);

  if (!held) return <LocalLocked command={command} lead={lockedReason()} />;
  if (loaded.kind === "loading") return <Starting />;
  if (loaded.kind === "locked") {
    return <LocalLocked command={command} lead={loaded.message} />;
  }
  const { view: home } = loaded;
  const firstRun = home.workspaces.length === 0 && home.servers.length === 0;
  const renamedAs =
    home.workspaces.find((workspace) => workspace.id === renamed?.id)?.name ??
    null;
  const creating = open === "create" || (firstRun && open !== "join");

  return (
    <main className="home">
      <header className="home-head">
        <Logo size={36} />
        <h1 className="home-title">
          {firstRun ? "Welcome to CoNotes" : "Workspaces"}
        </h1>
        {firstRun && (
          <p className="home-lead">
            A workspace is a folder of Markdown pages on this computer. You and
            your agents write in it together.
          </p>
        )}
      </header>

      {renamedAs !== null && renamed !== null && (
        <p className="home-notice" role="status">
          Opened “{renamed.from}” as “{renamedAs}”, because you already have a
          workspace called “{renamed.from}”.
        </p>
      )}

      {home.workspaces.length > 0 && (
        <section className="home-section" aria-labelledby="local-title">
          <h2 id="local-title" className="home-section-title">
            On this computer
          </h2>
          <ul className="home-list" aria-label="Workspaces on this computer">
            {home.workspaces.map((workspace) => (
              <WorkspaceRow
                key={workspace.id}
                workspace={workspace}
                homeFolder={home.homeFolder}
                onOpen={onOpen}
                onForgot={refresh}
              />
            ))}
          </ul>
        </section>
      )}

      {home.servers.map((server) => {
        const host = new URL(server.server).host;
        return (
          <section
            key={server.server}
            className="home-section"
            aria-label={`On ${host}`}
          >
            <h2 className="home-section-title">{host}</h2>
            <ul className="home-list">
              <ServerRow
                server={server}
                settingsFirst={server.server === settingsFor}
                onChanged={refresh}
              />
            </ul>
          </section>
        );
      })}

      {creating ? (
        <CreateWorkspace
          view={home}
          firstRun={firstRun}
          onCreated={onOpen}
          onCancel={() => {
            setOpen("none");
          }}
        />
      ) : open === "join" ? (
        <JoinServer
          onJoined={() => {
            setOpen("none");
            void refresh();
          }}
          onCancel={() => {
            setOpen("none");
          }}
        />
      ) : null}

      <nav className="home-actions" aria-label="More ways to start">
        {!creating && (
          <button
            type="button"
            className="button home-action"
            onClick={() => {
              setOpen("create");
            }}
          >
            New workspace
          </button>
        )}
        <button
          type="button"
          className="button home-action"
          onClick={() => {
            setOpen("browse");
          }}
        >
          Open a folder of notes
        </button>
        {open !== "join" && (
          <button
            type="button"
            className="button home-action"
            onClick={() => {
              setOpen("join");
            }}
          >
            Join a team server
          </button>
        )}
      </nav>

      {open === "browse" && (
        <FolderBrowser
          title="Open a folder of notes"
          start={null}
          list={listFolders}
          shortcuts={[
            { label: "Home", path: home.homeFolder },
            { label: "Here", path: home.here },
          ]}
          choose="Open this folder"
          onChoose={async (folder) => {
            const answer = await workspaceFrom("/api/home/open", { folder });
            if (!answer.ok) return answer.error.message;
            const { workspaceId, renamedFrom } = answer.value;
            if (renamedFrom === undefined) {
              onOpen(workspaceId);
              return null;
            }
            setRenamed({ id: workspaceId, from: renamedFrom });
            setOpen("none");
            await refresh();
            return null;
          }}
          onClose={() => {
            setOpen("none");
          }}
        />
      )}
    </main>
  );
}
