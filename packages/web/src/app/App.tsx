import { useState } from "react";
import type { ReactElement } from "react";
import type { Session } from "@conotes/protocol";
import { AccountCard } from "../accounts/AccountCard";
import { workspaceInPath, workspaceRoot } from "../accounts/routes";
import type { SocketClient } from "../connection/socketClient";
import type { HomeOpen } from "../home/Home";
import { Shell } from "../shell/Shell";
import { useStore } from "../state/store";
import { lastWorkspace, rememberWorkspace } from "../workspace/lastOpened";
import type { Where } from "../workspace/workspace";
import { WorkspaceProvider } from "../workspace/WorkspaceProvider";
import { Starting } from "./Starting";
import { chooseWorkspace } from "./workspaceChoice";

export function App({
  client,
  session,
  onSignOut,
  onHome,
}: {
  client: SocketClient;
  session: Exclude<Session, { kind: "signed-out" }>;
  onSignOut: () => void;
  onHome: (open: HomeOpen) => void;
}): ReactElement {
  const workspaces = useStore(client.workspaces, (list) => list);
  const [wanted, setWanted] = useState(() =>
    workspaceInPath(window.location.pathname),
  );
  const local = session.kind === "local";
  if (workspaces === null) return <Starting />;
  const chosen = chooseWorkspace(
    workspaces,
    session,
    local ? [wanted] : [wanted, lastWorkspace()],
  );
  if (chosen === null && local) {
    return (
      <AccountCard
        title="This workspace is not on your list"
        lead="It was removed from this computer's list, or its address changed."
      >
        <button
          type="button"
          className="button primary"
          onClick={() => {
            onHome("none");
          }}
        >
          Show my workspaces
        </button>
      </AccountCard>
    );
  }
  if (chosen === null) return <Starting />;
  if (session.kind === "user") rememberWorkspace(chosen.id);
  const root = workspaceRoot(chosen.id);
  if (!window.location.pathname.startsWith(root)) {
    window.history.replaceState(null, "", root);
  }
  const switchTo = (workspaceId: string): void => {
    client.leave(() => {
      window.history.pushState(null, "", workspaceRoot(workspaceId));
      setWanted(workspaceId);
    });
  };
  const where: Where = {
    place: {
      pageRoot: root,
      filesRoot: chosen.filesRoot,
      startPage: session.kind === "guest" ? session.pageId : null,
    },
    account:
      session.kind === "local"
        ? null
        : { session, switchTo, signOut: onSignOut },
    home: local ? { switchTo, show: onHome } : null,
  };
  return (
    <WorkspaceProvider
      key={chosen.id}
      workspaceId={chosen.id}
      client={client}
      where={where}
    >
      <Shell />
    </WorkspaceProvider>
  );
}
