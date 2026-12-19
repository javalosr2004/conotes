import type { ReactElement } from "react";
import { canEditAs, isTemplate } from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import { createPage } from "../workspace/actions";
import {
  useTree,
  useWorkspace,
  useWorkspaceState,
} from "../workspace/WorkspaceContext";

export function TemplateNote({
  entry,
}: {
  entry: TreeEntry;
}): ReactElement | null {
  const workspace = useWorkspace();
  const tree = useTree();
  const canEdit = useWorkspaceState((state) => canEditAs(state.access.role));
  if (!isTemplate(entry.path, (path) => tree.entries.has(path))) return null;
  return (
    <div className="page-template">
      <p>
        New pages can start as a copy of this. <code>{"{{title}}"}</code> and{" "}
        <code>{"{{date}}"}</code> are filled in.
      </p>
      {canEdit && (
        <button
          type="button"
          className="button"
          onClick={() => {
            createPage(workspace, null, entry);
          }}
        >
          Use template
        </button>
      )}
    </div>
  );
}
