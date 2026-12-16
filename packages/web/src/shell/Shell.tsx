import "../ui/button.css";
import "./shell.css";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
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
import { Dialogs } from "./Dialogs";
import { Notices } from "./Notices";
import { SidebarDrawer } from "./SidebarDrawer";
import { useNarrowScreen } from "./useNarrowScreen";

export function Shell(): ReactElement {
  const workspace = useWorkspace();
  const narrow = useNarrowScreen();
  const side = useSide((panel) => panel.open);
  const [choice, setChoice] = useState<{
    narrow: boolean;
    open: boolean;
  } | null>(null);
  const sidebarOpen = choice?.narrow === narrow ? choice.open : !narrow;
  const setSidebarOpen = (open: boolean): void => {
    setChoice({ narrow, open });
  };
  const closeOnNarrow = (): void => {
    if (narrow) setSidebarOpen(false);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        openDialog(workspace, { kind: "find" });
      } else if (event.key.toLowerCase() === "j") {
        event.preventDefault();
        workspace.side.update((panel) => toggled(panel, "chat"));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [workspace]);

  return (
    <div className="shell">
      {narrow ? (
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
          <TabBar />
          <ConnectionStatus />
          {!narrow && (
            <button
              type="button"
              className="button icon"
              aria-label="Comments"
              title="Comments"
              aria-pressed={side === "comments"}
              onClick={() => {
                workspace.side.update((panel) => toggled(panel, "comments"));
              }}
            >
              <Icon name="comment" />
            </button>
          )}
          <button
            type="button"
            className={narrow ? "button icon" : "button chat-toggle"}
            aria-label="Chat with agents"
            title="Chat (⌘J)"
            aria-keyshortcuts="Meta+J Control+J"
            aria-pressed={side === "chat"}
            onClick={() => {
              workspace.side.update((panel) => toggled(panel, "chat"));
            }}
          >
            <Icon name="chat" />
            {!narrow && <span aria-hidden="true">Chat</span>}
          </button>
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
    </div>
  );
}
