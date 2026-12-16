import { useState } from "react";
import type { ReactElement } from "react";
import type { Session } from "@conotes/protocol";
import { workspaceInPath, workspaceRoot } from "../accounts/routes";
import type { SocketClient } from "../connection/socketClient";
import { Shell } from "../shell/Shell";
import { useStore } from "../state/store";
import { localPlace } from "../workspace/workspace";
import type { Account, Place } from "../workspace/workspace";
import { WorkspaceProvider } from "../workspace/WorkspaceProvider";
import { Starting } from "./Starting";
import { chooseWorkspace } from "./workspaceChoice";

const lastWorkspaceKey = "conotes:last-workspace";

function remembered(): string | null {
  try {
    return window.localStorage.getItem(lastWorkspaceKey);
  } catch {
    return null;
  }
}

function remember(workspaceId: string): void {
  try {
    window.localStorage.setItem(lastWorkspaceKey, workspaceId);
  } catch {
    return;
  }
}

export function App({
  client,
  session,
  onSignOut,
}: {
  client: SocketClient;
  session: Exclude<Session, { kind: "signed-out" }>;
  onSignOut: () => void;
}): ReactElement {
  const workspaces = useStore(client.workspaces, (list) => list);
  const [wanted, setWanted] = useState(() =>
    workspaceInPath(window.location.pathname),
  );
  const chosen =
    workspaces === null
      ? null
      : session.kind === "local"
        ? (workspaces[0] ?? null)
        : chooseWorkspace(workspaces, session, [wanted, remembered()]);
  if (chosen === null) return <Starting />;
  if (session.kind === "local") {
    return (
      <WorkspaceProvider
        key={chosen.id}
        workspaceId={chosen.id}
        client={client}
        place={localPlace}
        account={null}
      >
        <Shell />
      </WorkspaceProvider>
    );
  }
  if (session.kind === "user") remember(chosen.id);
  const root = workspaceRoot(chosen.id);
  if (!window.location.pathname.startsWith(root)) {
    window.history.replaceState(null, "", root);
  }
  const place: Place = {
    pageRoot: root,
    filesRoot: `/files/${chosen.id}/`,
    startPage: session.kind === "guest" ? session.pageId : null,
  };
  const account: Account = {
    session,
    switchTo: (workspaceId) => {
      window.history.pushState(null, "", workspaceRoot(workspaceId));
      setWanted(workspaceId);
    },
    signOut: onSignOut,
  };
  return (
    <WorkspaceProvider
      key={chosen.id}
      workspaceId={chosen.id}
      client={client}
      place={place}
      account={account}
    >
      <Shell />
    </WorkspaceProvider>
  );
}
