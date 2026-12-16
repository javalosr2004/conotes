import "./sidebar.css";
import type { ReactElement } from "react";
import { Logo } from "../brand/Logo";
import { CloseIcon } from "../ui/icons";

export function Sidebar({
  workspaceName,
  onClose,
}: {
  workspaceName: string;
  onClose: (() => void) | null;
}): ReactElement {
  return (
    <div className="sidebar">
      <div className="sidebar-top">
        <Logo size={20} />
        <span className="workspace-name">{workspaceName}</span>
        {onClose && (
          <button
            type="button"
            className="button icon"
            aria-label="Close sidebar"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        )}
      </div>
      <nav className="page-tree" aria-labelledby="page-tree-label">
        <h2 id="page-tree-label" className="page-tree-label">
          Pages
        </h2>
      </nav>
    </div>
  );
}
