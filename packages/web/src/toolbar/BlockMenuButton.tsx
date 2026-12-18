import { useCommands } from "./useCommands";
import type { ReactElement } from "react";
import type { Placement } from "@floating-ui/react-dom";
import { MenuButton } from "../menus/MenuButton";
import { usePageState } from "../page/PageEditorContext";
import { Icon } from "../ui/icons";
import { blockLabel } from "./commands";

export function BlockMenuButton({
  placement,
  onOpenChange,
}: {
  placement: Placement;
  onOpenChange?: (open: boolean) => void;
}): ReactElement {
  const items = useCommands("turn");
  const block = usePageState((state) => state.snapshot?.block ?? null);
  return (
    <MenuButton
      label="Turn into"
      className="button tool-button block-button"
      keepFocus
      showLabel
      placement={placement}
      {...(onOpenChange === undefined ? {} : { onOpenChange })}
      items={items.map((item) => ({ ...item, checked: item.id === block }))}
    >
      <span className="visually-hidden">Turn into, current: </span>
      {blockLabel(block)}
      <Icon name="down" />
    </MenuButton>
  );
}
