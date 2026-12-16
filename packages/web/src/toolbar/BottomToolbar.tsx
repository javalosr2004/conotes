import "./toolbar.css";
import type { ReactElement } from "react";
import { MenuButton } from "../menus/MenuButton";
import { usePageEditor } from "../page/PageEditorContext";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { BlockMenuButton } from "./BlockMenuButton";
import { blockItems, dividerItem } from "./commands";
import type { CommandItem } from "./commands";

const insertItems: readonly CommandItem[] = [
  ...blockItems.filter((item) => item.id !== "paragraph"),
  dividerItem,
];

export function BottomToolbar({ pageId }: { pageId: string }): ReactElement {
  const workspace = useWorkspace();
  const { editor } = usePageEditor();
  return (
    <div className="toolbar-dock">
      <div className="toolbar" role="toolbar" aria-label="Formatting">
        <button
          type="button"
          className="button icon tool-button"
          aria-label="Undo"
          title="Undo"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            editor?.run({ kind: "undo" });
          }}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          className="button icon tool-button"
          aria-label="Redo"
          title="Redo"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            editor?.run({ kind: "redo" });
          }}
        >
          <Icon name="redo" />
        </button>
        <span className="tool-separator" />
        <BlockMenuButton placement="top-start" />
        <MenuButton
          label="Insert"
          className="button icon tool-button"
          keepFocus
          placement="top"
          items={insertItems.map((item) => ({
            id: item.id,
            label: item.label,
            icon: item.icon,
            onSelect: () => {
              editor?.run(item.command);
            },
          }))}
        >
          <Icon name="plus" />
        </MenuButton>
        <span className="tool-separator" />
        <button
          type="button"
          className="button icon tool-button"
          aria-label="Version history"
          title="Version history"
          onClick={() => {
            openDialog(workspace, { kind: "history", pageId });
          }}
        >
          <Icon name="history" />
        </button>
      </div>
    </div>
  );
}
