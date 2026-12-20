import type { ReactElement } from "react";
import { canEditAs, templatesFolder } from "@conotes/core";
import { Icon } from "../ui/icons";
import { createTemplate } from "../workspace/actions";
import { hasTemplates, sidebarChildren } from "../workspace/pageTree";
import {
  useTree,
  useWorkspace,
  useWorkspaceState,
} from "../workspace/WorkspaceContext";
import { PageTree } from "./PageTree";

export function Templates({
  onNavigate,
}: {
  onNavigate: () => void;
}): ReactElement | null {
  const workspace = useWorkspace();
  const tree = useTree();
  const canEdit = useWorkspaceState((state) => canEditAs(state.access.role));
  if (!hasTemplates(tree)) return null;
  return (
    <div className="sidebar-section">
      <div className="sidebar-heading">
        <h2 className="sidebar-label">Templates</h2>
        {canEdit && (
          <button
            type="button"
            className="button icon sidebar-heading-action"
            aria-label="New template"
            title="New template"
            onClick={() => {
              createTemplate(workspace);
              onNavigate();
            }}
          >
            <Icon name="plus" />
          </button>
        )}
      </div>
      <PageTree
        label="Templates"
        top={sidebarChildren(tree, templatesFolder)}
        onNavigate={onNavigate}
      />
    </div>
  );
}
