import type { DragEvent, KeyboardEvent, ReactElement } from "react";
import { canEditAs } from "@conotes/core";
import { Icon } from "../ui/icons";
import { useInbox } from "../inbox/inboxState";
import { useWorkspaceState } from "../workspace/WorkspaceContext";
import { roleAtEntry } from "../workspace/workspaceState";
import { EntryIcon } from "../ui/EntryIcon";
import { RenameField } from "./RenameField";
import type { DropPlacement, TreeRow } from "./treeRows";

export interface TreeRowHandlers {
  onFocus: () => void;
  onOpen: () => void;
  onToggle: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLLIElement>) => void;
  onMenu: (anchor: Element | { x: number; y: number }) => void;
  onAddChild: (anchor: Element) => void;
  onRename: (title: string | null) => void;
  onDragStart: (event: DragEvent<HTMLLIElement>) => void;
  onDragOver: (event: DragEvent<HTMLLIElement>) => void;
  onDrop: (event: DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
}

export function TreeRowView({
  row,
  focused,
  current,
  renaming,
  drop,
  handlers,
}: {
  row: TreeRow;
  focused: boolean;
  current: boolean;
  renaming: boolean;
  drop: DropPlacement | null;
  handlers: TreeRowHandlers;
}): ReactElement {
  const { entry } = row;
  const editable = useWorkspaceState((state) =>
    canEditAs(roleAtEntry(state, entry)),
  );
  const unread = useInbox((inbox) => inbox.pages.has(entry.id ?? ""));
  return (
    <li
      role="treeitem"
      id={`tree-${entry.path}`}
      aria-level={row.level}
      aria-posinset={row.position}
      aria-setsize={row.siblings}
      aria-expanded={row.hasChildren ? row.expanded : undefined}
      aria-current={current ? "page" : undefined}
      aria-selected={current}
      aria-label={entry.title}
      tabIndex={focused ? 0 : -1}
      className="tree-row"
      data-drop={drop ?? undefined}
      draggable={!renaming}
      style={{ paddingInlineStart: 4 + (row.level - 1) * 14 }}
      onFocus={(event) => {
        if (event.target === event.currentTarget) handlers.onFocus();
      }}
      onKeyDown={handlers.onKeyDown}
      onClick={handlers.onOpen}
      onContextMenu={(event) => {
        event.preventDefault();
        handlers.onMenu({ x: event.clientX, y: event.clientY });
      }}
      onDragStart={handlers.onDragStart}
      onDragOver={handlers.onDragOver}
      onDrop={handlers.onDrop}
      onDragEnd={handlers.onDragEnd}
    >
      <span
        className="tree-chevron"
        data-open={row.expanded}
        onClick={(event) => {
          if (!row.hasChildren) return;
          event.stopPropagation();
          handlers.onToggle();
        }}
      >
        {row.hasChildren && <Icon name="chevron" />}
      </span>
      <span className="tree-icon">
        <EntryIcon entry={entry} />
      </span>
      {renaming ? (
        <RenameField title={entry.title} onDone={handlers.onRename} />
      ) : (
        <span className="tree-title">{entry.title}</span>
      )}
      {unread && !renaming && (
        <span className="unread-dot tree-unread" aria-label="New" />
      )}
      {!renaming && (
        <span className="tree-actions">
          <button
            type="button"
            className="button icon tree-action"
            tabIndex={-1}
            aria-label={`More for ${entry.title}`}
            title="More"
            onClick={(event) => {
              event.stopPropagation();
              handlers.onMenu(event.currentTarget);
            }}
          >
            <Icon name="more" />
          </button>
          {entry.kind === "page" && editable && (
            <button
              type="button"
              className="button icon tree-action"
              tabIndex={-1}
              aria-label={`New page in ${entry.title}`}
              title="New page inside"
              onClick={(event) => {
                event.stopPropagation();
                handlers.onAddChild(event.currentTarget);
              }}
            >
              <Icon name="plus" />
            </button>
          )}
        </span>
      )}
    </li>
  );
}
