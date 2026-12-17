import "./home.css";
import "../ui/button.css";
import "../ui/field.css";
import { useCallback, useEffect, useState } from "react";
import type { ReactElement } from "react";
import type { HomeView } from "@conotes/protocol";
import { AccountCard } from "../accounts/AccountCard";
import { forgetLocalKey } from "../accounts/localKey";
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

type Open = "none" | "create" | "browse" | "join";

export function Home({
  onOpen,
}: {
  onOpen: (workspaceId: string) => void;
}): ReactElement {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [open, setOpen] = useState<Open>("none");
  const [settingsFor] = useState(() =>
    new URLSearchParams(window.location.search).get("server"),
  );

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
    void refresh();
    const timer = window.setInterval(
      () => void refresh(),
      approving ? 1500 : 5000,
    );
    return () => {
      window.clearInterval(timer);
    };
  }, [refresh, approving]);

  if (loaded.kind === "loading") return <Starting />;
  if (loaded.kind === "locked") {
    return (
      <AccountCard title="Open CoNotes from its link" lead={loaded.message}>
        <p className="account-foot">
          For a new link, run <code>npx conotes open</code> in a terminal on
          this computer. Each link works once, so this computer&apos;s notes
          stay yours.
        </p>
      </AccountCard>
    );
  }
  const { view: home } = loaded;
  const firstRun = home.workspaces.length === 0 && home.servers.length === 0;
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

      {home.workspaces.length > 0 && (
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
      )}

      {home.servers.length > 0 && (
        <section className="home-section" aria-labelledby="servers-title">
          <h2 id="servers-title" className="home-section-title">
            Team servers
          </h2>
          <ul className="home-list" aria-label="Team servers">
            {home.servers.map((server) => (
              <ServerRow
                key={server.server}
                server={server}
                settingsFirst={server.server === settingsFor}
                onChanged={refresh}
              />
            ))}
          </ul>
        </section>
      )}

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
            onOpen(answer.value);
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
