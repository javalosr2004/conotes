import "./sidebar.css";
import type { ReactElement } from "react";
import { Logo } from "../brand/Logo";
import { Icon } from "../ui/icons";
import { createPage, openDialog, showTrash } from "../workspace/actions";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
import { canEditAs } from "@conotes/core";
import { WorkspaceSwitcher } from "../team/WorkspaceSwitcher";
import { Favorites } from "./Favorites";
import { PageTree } from "./PageTree";

export function Sidebar({
  onClose,
  onNavigate,
}: {
  onClose: (() => void) | null;
  onNavigate: () => void;
}): ReactElement {
  const workspace = useWorkspace();
  const name = useWorkspaceState((state) => state.name);
  const canEdit = useWorkspaceState((state) => canEditAs(state.access.role));
  const findShortcut = /Mac|iPhone|iPad/.test(navigator.userAgent)
    ? "⌘K"
    : "Ctrl K";
  return (
    <div className="sidebar">
      <div className="sidebar-top">
        <Logo size={20} />
        {workspace.account === null && workspace.home === null ? (
          <span className="workspace-name">{name || "CoNotes"}</span>
        ) : (
          <WorkspaceSwitcher name={name || "CoNotes"} />
        )}
        {onClose && (
          <button
            type="button"
            className="button icon sidebar-close"
            aria-label="Close sidebar"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <div className="sidebar-actions">
        <button
          type="button"
          className="button sidebar-link"
          aria-keyshortcuts="Meta+K Control+K"
          onClick={() => {
            onNavigate();
            openDialog(workspace, { kind: "find" });
          }}
        >
          <Icon name="search" />
          <span>Search</span>
          <kbd aria-hidden="true">{findShortcut}</kbd>
        </button>
        {canEdit && (
          <button
            type="button"
            className="button sidebar-link"
            onClick={() => {
              createPage(workspace, null);
              onNavigate();
            }}
          >
            <Icon name="plus" />
            <span>New page</span>
          </button>
        )}
      </div>
      <nav className="sidebar-scroll" aria-label="Workspace">
        <Favorites onNavigate={onNavigate} />
        <div className="sidebar-section">
          <div className="sidebar-heading">
            <h2 className="sidebar-label">Pages</h2>
            {canEdit && (
              <button
                type="button"
                className="button icon sidebar-heading-action"
                aria-label="New page"
                title="New page"
                onClick={() => {
                  createPage(workspace, null);
                  onNavigate();
                }}
              >
                <Icon name="plus" />
              </button>
            )}
          </div>
          <PageTree onNavigate={onNavigate} />
        </div>
      </nav>
      <div className="sidebar-bottom">
        <button
          type="button"
          className="button sidebar-link"
          onClick={() => {
            onNavigate();
            openDialog(workspace, { kind: "computers" });
          }}
        >
          <Icon name="computer" />
          <span>Computers</span>
        </button>
        {canEdit && (
          <button
            type="button"
            className="button sidebar-link"
            onClick={() => {
              onNavigate();
              showTrash(workspace);
            }}
          >
            <Icon name="trash" />
            <span>Trash</span>
          </button>
        )}
      </div>
    </div>
  );
}
