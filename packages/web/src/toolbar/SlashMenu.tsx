import "../menus/menu.css";
import { useRef } from "react";
import type { ReactElement } from "react";
import { useSlidingHighlight } from "../menus/useSlidingHighlight";
import { usePageEditor } from "../page/PageEditorContext";
import { withSlash } from "../page/editorView";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { slashItems } from "./commands";
import { useEditorFloating } from "./useEditorFloating";

export function SlashMenu(): ReactElement | null {
  const { editor, view, pane } = usePageEditor();
  const slash = useStore(view, (state) => state.slash);
  const list = useRef<HTMLDivElement>(null);
  const items = slash === null ? [] : slashItems(slash.query);
  const active = slash?.active ?? -1;
  const highlight = useSlidingHighlight(list, active, "[role='option']");
  const { setFloating, style } = useEditorFloating(
    slash === null ? null : (editor?.slashRect ?? null),
    pane,
    "bottom-start",
    slash,
  );
  if (slash === null || editor === null) return null;
  return (
    <div
      ref={(element) => {
        list.current = element;
        setFloating(element);
      }}
      className="menu slash-menu"
      role="listbox"
      aria-label="Insert block"
      style={style}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      <div className="menu-highlight" style={highlight} aria-hidden="true" />
      {items.length === 0 && <p className="menu-empty">No matches</p>}
      {items.map((item, index) => (
        <div
          key={item.id}
          role="option"
          aria-selected={index === active}
          className="menu-item"
          data-active={index === active}
          onPointerMove={() => {
            if (index !== active) {
              view.update((current) =>
                current.slash === null
                  ? current
                  : { ...current, slash: { ...current.slash, active: index } },
              );
            }
          }}
          onClick={() => {
            view.update((current) => withSlash(current, null));
            editor.run(item.command, { replaceSlash: true });
          }}
        >
          <Icon name={item.icon} />
          <span className="menu-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}
