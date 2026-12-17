import "../menus/menu.css";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { isMenuKey, stepIndex } from "../menus/menuNavigation";
import { useSlidingHighlight } from "../menus/useSlidingHighlight";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { Icon } from "../ui/icons";
import { slashItems } from "./commands";
import { useEditorFloating } from "./useEditorFloating";

export function SlashMenu(): ReactElement | null {
  const { session, editor, dock } = usePageEditor();
  const query = usePageState((state) => state.snapshot?.slash?.query ?? null);
  const focused = usePageState((state) => state.proseFocused);
  const [chosen, setChosen] = useState({ query: "", index: 0 });
  const list = useRef<HTMLDivElement | null>(null);
  const open = query !== null && focused;
  const items = useMemo(() => (open ? slashItems(query) : []), [open, query]);
  const active =
    items.length === 0
      ? -1
      : chosen.query === query
        ? Math.min(chosen.index, items.length - 1)
        : 0;
  const highlight = useSlidingHighlight(list, active, "[role='option']");
  const { setFloating, style } = useEditorFloating({
    rect: open ? () => editor.selectionRect() : null,
    placement: "bottom-start",
    fallback: "top-start",
    boundary: null,
    avoid: dock,
    limitHeight: 360,
    revision: query,
  });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isMenuKey(event.key)) {
        const index = stepIndex(
          items.map(() => false),
          active,
          event.key,
        );
        setChosen({ query, index });
      } else if (event.key === "Enter" || event.key === "Tab") {
        const item = items[active];
        if (item === undefined) return;
        editor.chooseSlash(item.id);
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    session.place.addEventListener("keydown", onKeyDown, true);
    return () => {
      session.place.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, items, active, query, editor, session]);

  useEffect(() => {
    const options = list.current?.querySelectorAll("[role='option']");
    options?.[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;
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
      {items.length === 0 && (
        <p className="menu-empty" role="option" aria-disabled="true">
          No matching command
        </p>
      )}
      {items.map((item, index) => (
        <div
          key={item.id}
          role="option"
          aria-selected={index === active}
          className="menu-item"
          data-active={index === active}
          onPointerMove={() => {
            if (index !== active) setChosen({ query, index });
          }}
          onClick={() => {
            editor.chooseSlash(item.id);
          }}
        >
          <Icon name={item.icon} />
          <span className="menu-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}
