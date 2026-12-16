import "./outline.css";
import type { ReactElement } from "react";
import { MenuButton } from "../menus/MenuButton";
import { Icon } from "../ui/icons";
import { usePageEditor } from "../page/PageEditorContext";
import { useActiveHeading, useOutline } from "./useActiveHeading";

export function OutlineSelect(): ReactElement | null {
  const outline = useOutline();
  const active = useActiveHeading(outline);
  const { editor } = usePageEditor();
  if (outline.length < 2) return null;
  const current = outline[active]?.text ?? "Outline";
  return (
    <div className="outline-select">
      <MenuButton
        label="Outline"
        className="button outline-select-button"
        showLabel
        items={outline.map((heading, index) => ({
          id: String(index),
          label: heading.text || "Untitled heading",
          checked: index === active,
          onSelect: () => {
            editor.scrollToBlock(heading.id);
          },
        }))}
      >
        <span className="visually-hidden">Outline: </span>
        <span className="outline-select-text">{current}</span>
        <Icon name="down" />
      </MenuButton>
    </div>
  );
}
