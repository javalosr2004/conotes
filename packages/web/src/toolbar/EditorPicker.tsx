import "../menus/menu.css";
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { PickList, pickerKey } from "../menus/PickList";
import type { PickItem } from "../menus/PickList";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { useEditorFloating } from "./useEditorFloating";

export function EditorPicker<T extends PickItem>({
  query,
  items,
  label,
  empty,
  onPick,
}: {
  query: string | null;
  items: readonly T[];
  label: string;
  empty: string;
  onPick: (item: T) => void;
}): ReactElement | null {
  const { session, editor, dock } = usePageEditor();
  const focused = usePageState((state) => state.proseFocused);
  const [chosen, setChosen] = useState({ query: "", index: 0 });
  const open = query !== null && focused;
  const active =
    chosen.query === query ? Math.min(chosen.index, items.length - 1) : 0;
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
      const next = pickerKey(event.key, items.length, active);
      if (next === null) return;
      const item = items[active];
      if (next === "pick" && item !== undefined) onPick(item);
      else if (next !== "pick") setChosen({ query, index: next });
      event.preventDefault();
      event.stopPropagation();
    };
    session.place.addEventListener("keydown", onKeyDown, true);
    return () => {
      session.place.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, items, active, query, onPick, session]);

  if (!open) return null;
  return (
    <PickList
      label={label}
      items={items}
      active={active}
      empty={empty}
      className="menu slash-menu"
      style={style}
      listRef={setFloating}
      onActive={(index) => {
        setChosen({ query, index });
      }}
      onPick={onPick}
    />
  );
}
