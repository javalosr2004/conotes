import type { ReactElement } from "react";
import type { Placement } from "@floating-ui/react-dom";
import { MenuButton } from "../menus/MenuButton";
import { usePageEditor } from "../page/PageEditorContext";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { blockItems, blockLabel } from "./commands";

export function BlockMenuButton({
  placement,
  onOpenChange,
}: {
  placement: Placement;
  onOpenChange?: (open: boolean) => void;
}): ReactElement {
  const { editor, view } = usePageEditor();
  const block = useStore(
    view,
    (state) => state.selection?.block ?? "paragraph",
  );
  return (
    <MenuButton
      label="Turn into"
      className="button tool-button block-button"
      keepFocus
      showLabel
      placement={placement}
      {...(onOpenChange === undefined ? {} : { onOpenChange })}
      items={blockItems.map((item) => ({
        id: item.id,
        label: item.label,
        icon: item.icon,
        checked: item.id === block,
        onSelect: () => {
          editor?.run(item.command);
        },
      }))}
    >
      <span className="visually-hidden">Turn into, current: </span>
      {blockLabel(block)}
      <Icon name="down" />
    </MenuButton>
  );
}
