import { useEffect, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import type { SocketClient } from "../connection/socketClient";
import { activeUrl, receiveMessage } from "./receive";
import { createWorkspace } from "./workspace";
import type { Account, Place } from "./workspace";
import { WorkspaceContext } from "./WorkspaceContext";

export function WorkspaceProvider({
  workspaceId,
  client,
  place,
  account,
  children,
}: {
  workspaceId: string;
  client: SocketClient;
  place: Place;
  account: Account | null;
  children: ReactNode;
}): ReactElement {
  const [workspace] = useState(() =>
    createWorkspace(workspaceId, client, { place, account }),
  );

  useEffect(() => {
    const startUrl = window.location.pathname;
    const join = (): void => {
      client.send({
        type: "workspace.join",
        workspaceId,
        clientId: client.clientId,
      });
      workspace.pages.resubscribe();
      workspace.agents.resync();
    };
    const stopMessages = client.onMessage((message) => {
      receiveMessage(workspace, message, startUrl);
    });
    const stopOpen = client.onOpen(join);
    if (client.isOpen()) join();
    return () => {
      stopMessages();
      stopOpen();
    };
  }, [client, workspace, workspaceId]);

  useEffect(() => {
    const follow = (): void => {
      workspace.pages.retain(workspace.tabs.get().recent);
      const url = activeUrl(workspace);
      if (url !== null && url !== window.location.pathname) {
        window.history.replaceState(null, "", url);
      }
    };
    follow();
    const stopTabs = workspace.tabs.subscribe(follow);
    const stopTree = workspace.state.subscribe(follow);
    return () => {
      stopTabs();
      stopTree();
    };
  }, [workspace]);

  return <WorkspaceContext value={workspace}>{children}</WorkspaceContext>;
}
