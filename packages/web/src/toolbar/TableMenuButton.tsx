import type { ReactElement } from "react";
import type { TableCommand } from "@conotes/editor";
import { MenuButton } from "../menus/MenuButton";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { Icon } from "../ui/icons";

const tableItems: readonly { id: TableCommand; label: string }[] = [
  { id: "addRowBefore", label: "Insert row above" },
  { id: "addRowAfter", label: "Insert row below" },
  { id: "addColumnBefore", label: "Insert column left" },
  { id: "addColumnAfter", label: "Insert column right" },
  { id: "moveRowUp", label: "Move row up" },
  { id: "moveRowDown", label: "Move row down" },
  { id: "moveColumnLeft", label: "Move column left" },
  { id: "moveColumnRight", label: "Move column right" },
  { id: "deleteRow", label: "Delete row" },
  { id: "deleteColumn", label: "Delete column" },
  { id: "deleteTable", label: "Delete table" },
];

export function TableMenuButton(): ReactElement | null {
  const { editor } = usePageEditor();
  const able = usePageState((state) => state.snapshot?.table ?? null);
  if (able === null) return null;
  return (
    <MenuButton
      label="Table"
      className="button icon tool-button"
      keepFocus
      placement="top"
      items={tableItems.map((item) => ({
        id: item.id,
        label: item.label,
        disabled: !able.includes(item.id),
        danger: item.id.startsWith("delete"),
        onSelect: () => {
          editor.run(item.id);
        },
      }))}
    >
      <Icon name="table" />
    </MenuButton>
  );
}
