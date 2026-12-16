import "./toolbar.css";
import { useState } from "react";
import type { ReactElement } from "react";
import { usePageEditor } from "../page/PageEditorContext";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { BlockMenuButton } from "./BlockMenuButton";
import { markItems } from "./commands";
import { useEditorFloating } from "./useEditorFloating";

export function SelectionBubble(): ReactElement | null {
  const { editor, view, pane } = usePageEditor();
  const selection = useStore(view, (state) => state.selection);
  const [menuOpen, setMenuOpen] = useState(false);
  const visible =
    selection !== null && !selection.empty && (selection.focused || menuOpen);
  const { setFloating, style } = useEditorFloating(
    visible ? (editor?.selectionRect ?? null) : null,
    pane,
    "top",
    selection,
  );
  if (!visible || editor === null) return null;
  return (
    <div
      ref={setFloating}
      className="bubble"
      role="toolbar"
      aria-label="Selection"
      style={style}
    >
      <BlockMenuButton placement="bottom-start" onOpenChange={setMenuOpen} />
      <span className="tool-separator" />
      {markItems.map((item) => (
        <button
          key={item.mark}
          type="button"
          className="button icon tool-button"
          aria-label={item.label}
          title={item.label}
          aria-pressed={selection.marks.includes(item.mark)}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            editor.run({ kind: "mark", mark: item.mark });
          }}
        >
          <Icon name={item.icon} />
        </button>
      ))}
    </div>
  );
}
