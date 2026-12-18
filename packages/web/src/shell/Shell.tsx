import { Plugins } from "../plugins/Plugins";
import "../ui/button.css";
import "./shell.css";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { panelChats } from "../agents/agentsState";
import { useAgents } from "../agents/useAgents";
import { OpenPages } from "../page/OpenPages";
import { SidePanel } from "../side/SidePanel";
import { toggled } from "../side/panelState";
import { useSide } from "../side/useSide";
import { Sidebar } from "../sidebar/Sidebar";
import { TabBar } from "../tabs/TabBar";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { ConnectionStatus } from "./ConnectionStatus";
import { ExternalLink } from "../files/ExternalLink";
import { Dialogs } from "./Dialogs";
import { Notices } from "./Notices";
import { GuestBadge, ShareButton } from "../team/ShareButton";
import { InboxButton } from "../inbox/InboxButton";
import { SidebarDrawer } from "./SidebarDrawer";
import { useNarrowScreen } from "./useNarrowScreen";

export function Shell(): ReactElement {
  const workspace = useWorkspace();
  const guest = workspace.account?.session.kind === "guest";
  const narrow = useNarrowScreen();
  const side = useSide((panel) => panel.open);
  const working = useAgents((state) =>
    panelChats(state.chats).some(
      (chat) => chat.status === "running" || chat.status === "asking",
    ),
  );
  const [choice, setChoice] = useState<{
    narrow: boolean;
    open: boolean;
  } | null>(null);
  const sidebarOpen =
    !guest && (choice?.narrow === narrow ? choice.open : !narrow);
  const setSidebarOpen = (open: boolean): void => {
    setChoice({ narrow, open });
  };
  const closeOnNarrow = (): void => {
    if (narrow) setSidebarOpen(false);
  };

  useEffect(() => {
    const onKeyDown = workspace.runtime.keydown;
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [workspace, guest]);

  useEffect(() => {
    const keepAppOpen = (event: DragEvent): void => {
      if (event.dataTransfer?.types.includes("Files") === true) {
        event.preventDefault();
      }
    };
    window.addEventListener("dragover", keepAppOpen);
    window.addEventListener("drop", keepAppOpen);
    return () => {
      window.removeEventListener("dragover", keepAppOpen);
      window.removeEventListener("drop", keepAppOpen);
    };
  }, []);

  return (
    <div className="shell">
      {guest ? null : narrow ? (
        <SidebarDrawer
          open={sidebarOpen}
          onClose={() => {
            setSidebarOpen(false);
          }}
        >
          <Sidebar
            onClose={() => {
              setSidebarOpen(false);
            }}
            onNavigate={closeOnNarrow}
          />
        </SidebarDrawer>
      ) : (
        <aside
          id="sidebar"
          className="sidebar-panel"
          aria-label="Sidebar"
          hidden={!sidebarOpen}
        >
          <Sidebar onClose={null} onNavigate={closeOnNarrow} />
        </aside>
      )}
      <div className="workspace">
        <header className="topbar">
          {guest ? (
            <GuestBadge />
          ) : (
            <button
              type="button"
              className="button icon"
              aria-label="Sidebar"
              title="Sidebar"
              aria-expanded={sidebarOpen}
              aria-controls="sidebar"
              onClick={() => {
                setSidebarOpen(!sidebarOpen);
              }}
            >
              <Icon name="sidebar" />
            </button>
          )}
          <TabBar />
          <ConnectionStatus />
          <ShareButton />
          {!guest && <InboxButton />}
          {!guest && (
            <button
              type="button"
              className="button icon panel-toggle"
              aria-label="Chat"
              title="Chat (⌘J)"
              aria-keyshortcuts="Meta+J Control+J"
              aria-expanded={side}
              onClick={() => {
                workspace.side.update(toggled);
              }}
            >
              <Icon name="panel" />
              {!side && working && (
                <span className="panel-working" aria-hidden="true" />
              )}
            </button>
          )}
          {narrow && (
            <button
              type="button"
              className="button icon"
              aria-label="Search"
              title="Search"
              onClick={() => {
                openDialog(workspace, { kind: "find" });
              }}
            >
              <Icon name="search" />
            </button>
          )}
        </header>
        <main className="pages">
          <OpenPages />
        </main>
      </div>
      <SidePanel />
      <Notices />
      <Dialogs />
      {!guest && <Plugins />}
      <ExternalLink />
    </div>
  );
}
