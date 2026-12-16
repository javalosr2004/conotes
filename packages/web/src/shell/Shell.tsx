import "../ui/button.css";
import "./shell.css";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { OpenPages } from "../page/OpenPages";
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
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        openDialog(workspace, { kind: "find" });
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
      <Notices />
      <Dialogs />
    </div>
  );
}
