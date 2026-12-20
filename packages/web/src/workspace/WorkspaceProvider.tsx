import { useEffect, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import type { SocketClient } from "../connection/socketClient";
import { leaveOnceSaved } from "./leaving";
import { rememberPage } from "./lastOpened";
import { activeUrl, receiveMessage } from "./receive";
import { createWorkspace } from "./workspace";
import type { Where } from "./workspace";
import { WorkspaceContext } from "./WorkspaceContext";
import { markShownSeen } from "../inbox/inboxActions";
import { showBrowserNotices } from "../inbox/browserNotices";

export function WorkspaceProvider({
  workspaceId,
  client,
  where,
  children,
}: {
  workspaceId: string;
  client: SocketClient;
  where: Where;
  children: ReactNode;
}): ReactElement {
  const [workspace] = useState(() =>
    createWorkspace(workspaceId, client, where),
  );

  useEffect(() => {
    if (!import.meta.env.DEV && import.meta.env.VITE_CONOTES_E2E !== "1")
      return;
    Object.defineProperty(window, "conotesTestApp", {
      value: workspace.runtime.app,
      configurable: true,
    });
    return () => {
      Reflect.deleteProperty(window, "conotesTestApp");
    };
  }, [workspace]);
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

  useEffect(() => {
    let last: string | null = null;
    return workspace.tabs.subscribe(() => {
      const { active } = workspace.tabs.get();
      if (active === null || active === last) return;
      last = active;
      rememberPage(workspaceId, active);
    });
  }, [workspace, workspaceId]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent): void => {
      if (workspace.pages.hasUnsaved()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    const stopGuard = client.guardLeaving(leaveOnceSaved(workspace));
    return () => {
      window.removeEventListener("beforeunload", warn);
      stopGuard();
    };
  }, [client, workspace]);

  useEffect(() => markShownSeen(workspace), [workspace]);
  useEffect(() => showBrowserNotices(workspace), [workspace]);

  return <WorkspaceContext value={workspace}>{children}</WorkspaceContext>;
}
