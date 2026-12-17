import type { ReactElement } from "react";
import type { TreeEntry } from "@conotes/protocol";
import { PageEmoji } from "../ui/EntryIcon";
import { openEntry } from "../workspace/actions";
import { ancestorsOf } from "../workspace/pageTree";
import { useTree, useWorkspace } from "../workspace/WorkspaceContext";

export function Breadcrumbs({
  entry,
}: {
  entry: TreeEntry;
}): ReactElement | null {
  const workspace = useWorkspace();
  const ancestors = ancestorsOf(useTree(), entry.path);
  if (ancestors.length === 0) return null;
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumbs">
      {ancestors.map((ancestor) => (
        <button
          key={ancestor.path}
          type="button"
          className="button breadcrumb"
          onClick={() => {
            openEntry(workspace, ancestor);
          }}
        >
          {ancestor.icon !== undefined && <PageEmoji icon={ancestor.icon} />}
          {ancestor.title}
        </button>
      ))}
    </nav>
  );
}
