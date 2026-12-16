import "./toolbar.css";
import type { ReactElement } from "react";
import { MenuButton } from "../menus/MenuButton";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { Icon } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { BlockMenuButton } from "./BlockMenuButton";
import { insertItems } from "./commands";
import { TableMenuButton } from "./TableMenuButton";

function HistoryStep({
  label,
  icon,
  enabled,
  onRun,
}: {
  label: string;
  icon: IconName;
  enabled: boolean;
  onRun: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="button icon tool-button"
      aria-label={label}
      title={label}
      aria-disabled={!enabled}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        if (enabled) onRun();
      }}
    >
      <Icon name={icon} />
    </button>
  );
}

export function BottomToolbar(): ReactElement {
  const workspace = useWorkspace();
  const { session, editor } = usePageEditor();
  const canUndo = usePageState((state) => state.snapshot?.canUndo ?? false);
  const canRedo = usePageState((state) => state.snapshot?.canRedo ?? false);
  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <HistoryStep
        label="Undo"
        icon="undo"
        enabled={canUndo}
        onRun={() => {
          editor.run("undo");
        }}
      />
      <HistoryStep
        label="Redo"
        icon="redo"
        enabled={canRedo}
        onRun={() => {
          editor.run("redo");
        }}
      />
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
            editor.run(item.id);
          },
        }))}
      >
        <Icon name="plus" />
      </MenuButton>
      <TableMenuButton />
      <span className="tool-separator" />
      <button
        type="button"
        className="button icon tool-button"
        aria-label="Version history"
        title="Version history"
        onClick={() => {
          openDialog(workspace, { kind: "history", pageId: session.pageId });
        }}
      >
        <Icon name="history" />
      </button>
    </div>
  );
}
