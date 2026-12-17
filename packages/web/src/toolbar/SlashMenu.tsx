import { useMemo } from "react";
import type { ReactElement } from "react";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { slashItems } from "./commands";
import { EditorPicker } from "./EditorPicker";

export function SlashMenu(): ReactElement | null {
  const { editor } = usePageEditor();
  const query = usePageState((state) => state.snapshot?.slash?.query ?? null);
  const items = useMemo(
    () => (query === null ? [] : slashItems(query)),
    [query],
  );
  return (
    <EditorPicker
      query={query}
      items={items}
      label="Insert block"
      empty="No matching command"
      onPick={(item) => {
        editor.chooseSlash(item.id);
      }}
    />
  );
}
