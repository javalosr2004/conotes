import type { ReactElement } from "react";
import type { TreeEntry } from "@conotes/protocol";
import { Icon } from "../ui/icons";
import { openEntry } from "../workspace/actions";
import {
  childFolderOf,
  entryById,
  fileChildren,
  pageChildren,
} from "../workspace/pageTree";
import { useTree, useWorkspace } from "../workspace/WorkspaceContext";
import { entryIcon } from "../sidebar/entryIcon";
import type { LinkedFrom } from "./pageState";

interface Item {
  entry: TreeEntry;
  snippet: string;
}

function EntryList({
  label,
  items,
}: {
  label: string;
  items: readonly Item[];
}): ReactElement | null {
  const workspace = useWorkspace();
  if (items.length === 0) return null;
  return (
    <section className="page-files-group" aria-label={label}>
      <h2 className="page-files-label">{label}</h2>
      <ul>
        {items.map(({ entry, snippet }) => (
          <li key={entry.path}>
            <button
              type="button"
              className="button page-files-item"
              onClick={() => {
                openEntry(workspace, entry);
              }}
            >
              <span className="page-files-icon">
                {entry.icon ?? <Icon name={entryIcon(entry)} />}
              </span>
              <span className="page-files-text">
                <span>{entry.title}</span>
                {snippet !== "" && (
                  <span className="page-files-snippet">{snippet}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const withoutSnippet = (entry: TreeEntry): Item => ({ entry, snippet: "" });

export function PageFiles({
  entry,
  linkedFrom,
}: {
  entry: TreeEntry;
  linkedFrom: LinkedFrom;
}): ReactElement | null {
  const tree = useTree();
  const folder = childFolderOf(entry);
  const pages = folder === null ? [] : pageChildren(tree, folder);
  const files = folder === null ? [] : fileChildren(tree, folder);
  const linking = linkedFrom.flatMap(({ pageId, snippet }) => {
    const from = entryById(tree, pageId);
    return from?.kind === "page" ? [{ entry: from, snippet }] : [];
  });
  if (pages.length + files.length + linking.length === 0) return null;
  return (
    <div className="page-files">
      <EntryList label="Pages" items={pages.map(withoutSnippet)} />
      <EntryList label="Files" items={files.map(withoutSnippet)} />
      <EntryList label="Linked from" items={linking} />
    </div>
  );
}
