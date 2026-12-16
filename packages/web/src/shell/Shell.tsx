import "../ui/button.css";
import "./shell.css";
import { useState } from "react";
import type { ReactElement } from "react";
import { SidebarIcon } from "../ui/icons";
import { Sidebar } from "./Sidebar";
import { SidebarDrawer } from "./SidebarDrawer";
import { useNarrowScreen } from "./useNarrowScreen";

export function Shell({
  workspaceName,
}: {
  workspaceName: string;
}): ReactElement {
  const narrow = useNarrowScreen();
  const [choice, setChoice] = useState<{
    narrow: boolean;
    open: boolean;
  } | null>(null);
  const sidebarOpen = choice?.narrow === narrow ? choice.open : !narrow;
  const setSidebarOpen = (open: boolean): void => {
    setChoice({ narrow, open });
  };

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
            workspaceName={workspaceName}
            onClose={() => {
              setSidebarOpen(false);
            }}
          />
        </SidebarDrawer>
      ) : (
        <aside
          id="sidebar"
          className="sidebar-panel"
          aria-label="Sidebar"
          hidden={!sidebarOpen}
        >
          <Sidebar workspaceName={workspaceName} onClose={null} />
        </aside>
      )}
      <div className="workspace">
        <header className="topbar">
          <button
            type="button"
            className="button icon"
            aria-label="Sidebar"
            aria-expanded={sidebarOpen}
            aria-controls="sidebar"
            onClick={() => {
              setSidebarOpen(!sidebarOpen);
            }}
          >
            <SidebarIcon />
          </button>
        </header>
        <main className="page-pane">
          <article className="page">
            <h1 className="page-title" data-placeholder="true">
              Untitled
            </h1>
          </article>
        </main>
      </div>
    </div>
  );
}
