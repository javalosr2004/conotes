import { useState } from "react";
import type { ReactElement } from "react";
import type { TreeEntry } from "@conotes/protocol";
import { EntryIcon } from "../ui/EntryIcon";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { movePage, openDialog } from "../workspace/actions";
import {
  childFolderOf,
  isWithin,
  parentOf,
  pageChildren,
  sortedChildren,
} from "../workspace/pageTree";
import type { TreeSource } from "../workspace/pageTree";
import { useTree, useWorkspace } from "../workspace/WorkspaceContext";

interface Destination {
  entry: TreeEntry | null;
  level: number;
}

function destinations(tree: TreeSource, moving: TreeEntry): Destination[] {
  const list: Destination[] = [{ entry: null, level: 0 }];
  const walk = (folder: string, level: number): void => {
    for (const entry of pageChildren(tree, folder)) {
      if (isWithin(entry.path, moving)) continue;
      list.push({ entry, level });
      const children = childFolderOf(entry);
      if (children !== null) walk(children, level + 1);
    }
  };
  walk("", 1);
  return list;
}

export function MoveDialog({ path }: { path: string }): ReactElement | null {
  const workspace = useWorkspace();
  const tree = useTree();
  const [filter, setFilter] = useState("");
  const moving = tree.entries.get(path);
  const close = (): void => {
    openDialog(workspace, null);
  };
  if (moving === undefined) return null;
  const currentParent = parentOf(tree, path)?.path ?? null;
  const words = filter.trim().toLowerCase();
  const shown = destinations(tree, moving).filter(
    (destination) =>
      words === "" ||
      (destination.entry?.title ?? "Top level").toLowerCase().includes(words),
  );

  const moveTo = (parent: TreeEntry | null): void => {
    const folder = parent === null ? "" : childFolderOf(parent);
    if (folder === null) return;
    const siblings = sortedChildren(tree, folder).filter(
      (entry) => entry.path !== path,
    );
    movePage(workspace, {
      path,
      parent: parent?.path ?? null,
      index: siblings.length,
    });
    close();
  };

  return (
    <Modal label={`Move ${moving.title}`} className="move" onClose={close}>
      <div className="find-input">
        <Icon name="search" />
        <input
          type="text"
          aria-label="Find a destination"
          placeholder={`Move “${moving.title}” to…`}
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
          }}
        />
      </div>
      <ul className="modal-body move-list" aria-label="Destinations">
        {shown.map(({ entry, level }) => {
          const here = (entry?.path ?? null) === currentParent;
          return (
            <li key={entry?.path ?? ""}>
              <button
                type="button"
                className="button move-destination"
                style={{ paddingInlineStart: 12 + level * 16 }}
                disabled={here}
                onClick={() => {
                  moveTo(entry);
                }}
              >
                {entry === null ? (
                  <Icon name="sidebar" />
                ) : (
                  <EntryIcon entry={entry} />
                )}
                <span>{entry?.title ?? "Top level"}</span>
                {here && <small>Current</small>}
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
