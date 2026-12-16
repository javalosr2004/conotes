import type { ReactElement } from "react";
import type { Placement } from "@floating-ui/react-dom";
import { MenuButton } from "../menus/MenuButton";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { Icon } from "../ui/icons";
import { blockLabel, turnIntoItems } from "./commands";

export function BlockMenuButton({
  placement,
  onOpenChange,
}: {
  placement: Placement;
  onOpenChange?: (open: boolean) => void;
}): ReactElement {
  const { editor } = usePageEditor();
  const block = usePageState((state) => state.snapshot?.block ?? null);
  return (
    <MenuButton
      label="Turn into"
      className="button tool-button block-button"
      keepFocus
      showLabel
      placement={placement}
      {...(onOpenChange === undefined ? {} : { onOpenChange })}
      items={turnIntoItems.map((item) => ({
        id: item.id,
        label: item.label,
        icon: item.icon,
        checked: item.id === block,
        onSelect: () => {
          editor.run(item.id);
        },
      }))}
    >
      <span className="visually-hidden">Turn into, current: </span>
      {blockLabel(block)}
      <Icon name="down" />
    </MenuButton>
  );
}
