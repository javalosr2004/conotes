import { mentionHref, newMentionId } from "@conotes/core";
import { useMemo } from "react";
import type { ReactElement } from "react";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { EditorPicker } from "../toolbar/EditorPicker";
import { useMentionChoices } from "./mentionChoices";

export function MentionMenu(): ReactElement | null {
  const { editor } = usePageEditor();
  const query = usePageState((state) => state.snapshot?.mention?.query ?? null);
  const choices = useMentionChoices();
  const items = useMemo(
    () => (query === null ? [] : choices(query)),
    [choices, query],
  );
  return (
    <EditorPicker
      query={query}
      items={items}
      label="Mention"
      empty="No one by that name"
      onPick={(item) => {
        editor.chooseMention(
          item.label,
          mentionHref(item.target, newMentionId()),
        );
      }}
    />
  );
}
