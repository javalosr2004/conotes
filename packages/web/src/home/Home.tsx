import "./home.css";
import "../ui/button.css";
import "../ui/field.css";
import { useCallback, useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { HomeView, HomeWorkspace, JoinedServer } from "@conotes/protocol";
import { AccountCard } from "../accounts/AccountCard";
import { Logo } from "../brand/Logo";
import { Starting } from "../app/Starting";
import { CreateWorkspace } from "./CreateWorkspace";
import { FolderBrowser } from "./FolderBrowser";
import { RemoteNotice } from "./AgentPlace";
import { JoinServer, ServerRow } from "./ServerRows";
import { MoveDialog } from "./MoveDialog";
import { MoveRow } from "./MoveRow";
import { WorkspaceRow } from "./WorkspaceRow";
import { listFolders, readHome, workspaceFrom } from "./homeApi";

type Loaded =
  | { kind: "loading" }
  | { kind: "failed"; message: string }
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

function isFor(server: JoinedServer, asked: URLSearchParams): boolean {
  const workspaceId = asked.get("workspace");
  return (
    server.state === "joined" &&
    server.server === asked.get("server") &&
    (workspaceId === null || server.workspaceId === workspaceId)
  );
}

export function Home({
  onOpen,
}: {
  onOpen: (workspaceId: string) => void;
}): ReactElement {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [open, setOpen] = useState<HomeOpen>(openInUrl);
  const [renamed, setRenamed] = useState<{ id: string; from: string } | null>(
    null,
  );
  const [settingsFor] = useState(
    () => new URLSearchParams(window.location.search),
  );

  const refresh = useCallback(
    () =>
      readHome().then((answer) => {
        setLoaded(
          answer.ok
            ? { kind: "ready", view: answer.value }
            : { kind: "failed", message: answer.error.message },
        );
      }),
    [],
  );

  const view = loaded.kind === "ready" ? loaded.view : null;
  const busy =
    view !== null &&
    (view.servers.some((server) => server.state === "approving") ||
      view.moves.some(
        (move) => move.state !== "moved" && move.state !== "failed",
      ));
  const [moving, setMoving] = useState<HomeWorkspace | null>(null);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), busy ? 1000 : 5000);
    return () => {
      window.clearInterval(timer);
    };
  }, [refresh, busy]);

  if (loaded.kind === "loading") return <Starting />;
  if (loaded.kind === "failed") {
    return (
      <AccountCard
        title="Your workspaces are not available"
        lead={loaded.message}
      >
        {null}
      </AccountCard>
    );
  }
  const { view: home } = loaded;
  const firstRun =
    home.workspaces.length === 0 &&
    home.servers.length === 0 &&
    home.moves.length === 0;
  const underWay = new Set(
    home.moves.flatMap((move) =>
      move.state === "failed" ? [] : [move.workspaceId],
    ),
  );
  const here = home.workspaces.filter(({ id }) => !underWay.has(id));
  const hosts = [...new Set(home.servers.map((item) => item.server))];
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

      {home.moves.length > 0 && (
        <ul className="home-list" aria-label="Moves to a server">
          {home.moves.map((move) => (
            <MoveRow
              key={move.workspaceId}
              move={move}
              homeFolder={home.homeFolder}
              onChanged={refresh}
            />
          ))}
        </ul>
      )}

      {here.length > 0 && (
        <section className="home-section" aria-labelledby="local-title">
          <h2 id="local-title" className="home-section-title">
            On this computer
          </h2>
          <ul className="home-list" aria-label="Workspaces on this computer">
            {here.map((workspace) => (
              <WorkspaceRow
                key={workspace.id}
                workspace={workspace}
                homeFolder={home.homeFolder}
                onOpen={onOpen}
                onMove={() => {
                  setMoving(workspace);
                }}
                onForgot={refresh}
              />
            ))}
          </ul>
        </section>
      )}

      {hosts.map((host) => {
        const joined = home.servers.filter((item) => item.server === host);
        const name = new URL(host).host;
        return (
          <section
            key={host}
            className="home-section"
            aria-label={`On ${name}`}
          >
            <h2 className="home-section-title">{name}</h2>
            <RemoteNotice servers={joined} onChanged={refresh} />
            <ul className="home-list">
              {joined.map((server) => (
                <ServerRow
                  key={server.address}
                  server={server}
                  alone={joined.length === 1}
                  settingsFirst={isFor(server, settingsFor)}
                  onChanged={refresh}
                />
              ))}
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
          localOnly={home.localOnly === true}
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

      {moving !== null && (
        <MoveDialog
          workspace={moving}
          knownServer={
            home.servers.find((server) => server.state === "joined")?.server ??
            ""
          }
          onStarted={() => {
            setMoving(null);
            void refresh();
          }}
          onClose={() => {
            setMoving(null);
          }}
        />
      )}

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
