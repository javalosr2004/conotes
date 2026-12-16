import type { ReactElement } from "react";
import type { TreeEntry } from "@conotes/protocol";
import { Icon } from "../ui/icons";
import { openEntry } from "../workspace/actions";
import {
  childFolderOf,
  fileChildren,
  pageChildren,
} from "../workspace/pageTree";
import { useTree, useWorkspace } from "../workspace/WorkspaceContext";
import { entryIcon } from "../sidebar/entryIcon";

function EntryList({
  label,
  entries,
}: {
  label: string;
  entries: readonly TreeEntry[];
}): ReactElement | null {
  const workspace = useWorkspace();
  if (entries.length === 0) return null;
  return (
    <section className="page-files-group" aria-label={label}>
      <h2 className="page-files-label">{label}</h2>
      <ul>
        {entries.map((entry) => (
          <li key={entry.path}>
            <button
              type="button"
              className="button page-files-item"
              onClick={() => {
                openEntry(workspace, entry);
              }}
            >
              <Icon name={entryIcon(entry)} />
              <span>{entry.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PageFiles({
  entry,
}: {
  entry: TreeEntry;
}): ReactElement | null {
  const tree = useTree();
  const folder = childFolderOf(entry);
  if (folder === null) return null;
  const pages = pageChildren(tree, folder);
  const files = fileChildren(tree, folder);
  if (pages.length === 0 && files.length === 0) return null;
  return (
    <div className="page-files">
      <EntryList label="Pages" entries={pages} />
      <EntryList label="Files" entries={files} />
    </div>
  );
}
